import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"

// Resolve extensionless relative TypeScript imports when running directly under Node 24+
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !specifier.endsWith(".ts") &&
      !specifier.endsWith(".js") &&
      !specifier.endsWith(".mjs") &&
      context.parentURL?.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL))
      const candidate = path.resolve(parentDir, `${specifier}.ts`)
      if (existsSync(candidate)) {
        return {
          url: pathToFileURL(candidate).href,
          shortCircuit: true,
        }
      }
    }
    return nextResolve(specifier, context)
  },
})

const { sanitizeChatMessage, sanitizeAuthorName, sanitizeReplyInput, MAX_CHAT_MESSAGE_LENGTH } =
  await import("../sanitize.ts")
const { ChatMessageDeduper, dedupeMessages } = await import("../dedupe.ts")
const { aggregateUnifiedChat, routeChatReply } = await import("../aggregator.ts")
const { youtubeChatAdapter } = await import("../youtube-chat.ts")
const { twitchChatAdapter } = await import("../twitch-chat.ts")

const NOW_MS = Date.parse("2026-06-01T12:00:00.000Z")
const FUTURE_EXPIRES_AT = Math.floor(NOW_MS / 1000) + 3600
const PAST_EXPIRES_AT = Math.floor(NOW_MS / 1000) - 300

const USER_A = "user_alice"
const USER_B = "user_bob"

const FIXTURE_DESTINATIONS = [
  {
    id: "dest_yt_a",
    userId: USER_A,
    platform: "youtube",
    label: "Alice YouTube",
    isEnabled: true,
  },
  {
    id: "dest_tw_a",
    userId: USER_A,
    platform: "twitch",
    label: "Alice Twitch",
    isEnabled: true,
  },
  {
    id: "dest_rtmp_a",
    userId: USER_A,
    platform: "custom_rtmp",
    label: "Alice Custom RTMP",
    isEnabled: true,
  },
]

const FIXTURE_ACCOUNTS = [
  {
    userId: USER_A,
    provider: "youtube-live",
    providerAccountId: "yt_chan_alice",
    accessToken: "yt_token_alice",
    refreshToken: "yt_refresh_alice",
    expiresAt: FUTURE_EXPIRES_AT,
    scope: "https://www.googleapis.com/auth/youtube",
  },
  {
    userId: USER_A,
    provider: "twitch",
    providerAccountId: "tw_broadcaster_alice",
    accessToken: "tw_token_alice",
    refreshToken: "tw_refresh_alice",
    expiresAt: FUTURE_EXPIRES_AT,
    scope: "user:read:chat user:write:chat",
  },
]

function makeMsg(overrides) {
  const source = overrides.source ?? "youtube"
  const externalMessageId = overrides.externalMessageId ?? "msg_1"
  const timestamp = overrides.timestamp ?? "2026-06-01T12:00:01.000Z"
  return {
    id: `${source}:${externalMessageId}`,
    source,
    externalMessageId,
    destinationId: source === "youtube" ? "dest_yt_a" : "dest_tw_a",
    destinationLabel: source === "youtube" ? "Alice YouTube" : "Alice Twitch",
    author: {
      id: "viewer_1",
      displayName: "ViewerOne",
      ...(overrides.author ?? {}),
    },
    message: overrides.message ?? "Hello stream!",
    timestamp,
    timestampMs: Date.parse(timestamp),
    ...overrides,
  }
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

test("1. Deduplication collapses reconnect replays while preserving distinct identical-text messages", () => {
  const deduper = new ChatMessageDeduper()

  const batch1 = [
    makeMsg({
      source: "youtube",
      externalMessageId: "yt_100",
      author: { id: "u1", displayName: "Sam" },
      message: "GG!",
      timestamp: "2026-06-01T12:00:01.000Z",
    }),
    makeMsg({
      source: "twitch",
      externalMessageId: "tw_100",
      author: { id: "u2", displayName: "Alex" },
      message: "GG!",
      timestamp: "2026-06-01T12:00:02.000Z",
    }),
  ]

  const firstMerge = deduper.merge(batch1)
  assert.equal(firstMerge.added.length, 2)
  assert.equal(firstMerge.duplicatesDropped, 0)

  // Simulate reconnect replay of yt_100 + same author sending "GG!" again with a NEW id +
  // Twitch reusing the exact same externalMessageId "yt_100" on a different platform
  const batch2 = [
    makeMsg({
      source: "youtube",
      externalMessageId: "yt_100", // duplicate reconnect replay -> drop
      author: { id: "u1", displayName: "Sam" },
      message: "GG!",
      timestamp: "2026-06-01T12:00:01.000Z",
    }),
    makeMsg({
      source: "youtube",
      externalMessageId: "yt_101", // distinct message with identical text & same author -> keep
      author: { id: "u1", displayName: "Sam" },
      message: "GG!",
      timestamp: "2026-06-01T12:00:03.000Z",
    }),
    makeMsg({
      source: "twitch",
      externalMessageId: "yt_100", // same externalMessageId on different platform -> keep
      author: { id: "u3", displayName: "Jordan" },
      message: "GG!",
      timestamp: "2026-06-01T12:00:04.000Z",
    }),
  ]

  const secondMerge = deduper.merge(batch2)
  assert.equal(secondMerge.duplicatesDropped, 1)
  assert.equal(secondMerge.added.length, 2)
  assert.equal(secondMerge.all.length, 4)
  assert.deepEqual(
    secondMerge.all.map((m) => m.id),
    ["youtube:yt_100", "twitch:tw_100", "youtube:yt_101", "twitch:yt_100"],
  )

  const batchResult = dedupeMessages([...batch1, ...batch2])
  assert.equal(batchResult.duplicatesDropped, 1)
  assert.equal(batchResult.messages.length, 4)
})

test("2. Reply routing isolation sends ONLY to the explicitly selected channel", async () => {
  const calls = { youtube: [], twitch: [] }

  const adapters = {
    youtube: {
      ...youtubeChatAdapter,
      async sendReply(params) {
        calls.youtube.push(params)
        return {
          ok: true,
          status: 200,
          sentMessage: makeMsg({
            source: "youtube",
            externalMessageId: "yt_reply_1",
            message: params.message,
          }),
        }
      },
    },
    twitch: {
      ...twitchChatAdapter,
      async sendReply(params) {
        calls.twitch.push(params)
        return {
          ok: true,
          status: 200,
          sentMessage: makeMsg({
            source: "twitch",
            externalMessageId: "tw_reply_1",
            message: params.message,
          }),
        }
      },
    },
  }

  // Reply targeting YouTube ONLY
  const ytReply = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_yt_a",
    message: "Thanks YouTube fam!",
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    adapters,
    nowMs: NOW_MS,
  })

  assert.equal(ytReply.ok, true)
  assert.equal(ytReply.platform, "youtube")
  assert.equal(calls.youtube.length, 1)
  assert.equal(calls.twitch.length, 0)

  // Reply targeting Twitch ONLY
  const twReply = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_tw_a",
    message: "Hello Twitch chat!",
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    adapters,
    nowMs: NOW_MS,
  })

  assert.equal(twReply.ok, true)
  assert.equal(twReply.platform, "twitch")
  assert.equal(calls.youtube.length, 1)
  assert.equal(calls.twitch.length, 1)
})

test("3. Read-only enforcement blocks replies when OAuth, write scope, destination, or platform is unavailable", async () => {
  let providerCalled = 0
  const spyAdapters = {
    youtube: {
      ...youtubeChatAdapter,
      async sendReply() {
        providerCalled += 1
        return { ok: true, status: 200 }
      },
    },
    twitch: {
      ...twitchChatAdapter,
      async sendReply() {
        providerCalled += 1
        return { ok: true, status: 200 }
      },
    },
  }

  // 3a. Missing OAuth account
  const missingOAuth = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_yt_a",
    message: "Hello",
    destinations: FIXTURE_DESTINATIONS,
    accounts: [],
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(missingOAuth.ok, false)
  assert.equal(missingOAuth.status, 403)
  assert.equal(missingOAuth.canReply, false)
  assert.equal(missingOAuth.readOnlyReason, "missing_oauth")

  // 3b. Read-only OAuth scope on YouTube & Twitch
  const readOnlyAccounts = [
    {
      ...FIXTURE_ACCOUNTS[0],
      scope: "https://www.googleapis.com/auth/youtube.readonly",
    },
    {
      ...FIXTURE_ACCOUNTS[1],
      scope: "user:read:chat",
    },
  ]
  const ytReadOnly = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_yt_a",
    message: "Hello",
    destinations: FIXTURE_DESTINATIONS,
    accounts: readOnlyAccounts,
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(ytReadOnly.ok, false)
  assert.equal(ytReadOnly.status, 403)
  assert.equal(ytReadOnly.canReply, false)
  assert.equal(ytReadOnly.readOnlyReason, "missing_scope")

  const twReadOnly = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_tw_a",
    message: "Hello",
    destinations: FIXTURE_DESTINATIONS,
    accounts: readOnlyAccounts,
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(twReadOnly.ok, false)
  assert.equal(twReadOnly.status, 403)
  assert.equal(twReadOnly.canReply, false)
  assert.equal(twReadOnly.readOnlyReason, "missing_scope")

  // 3c. Unsupported platform (custom_rtmp)
  const unsupported = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_rtmp_a",
    message: "Hello",
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(unsupported.ok, false)
  assert.equal(unsupported.status, 403)
  assert.equal(unsupported.canReply, false)
  assert.equal(unsupported.readOnlyReason, "unsupported_platform")

  // 3d. Disabled destination
  const disabledDest = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_yt_a",
    message: "Hello",
    destinations: [{ ...FIXTURE_DESTINATIONS[0], isEnabled: false }],
    accounts: FIXTURE_ACCOUNTS,
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(disabledDest.ok, false)
  assert.equal(disabledDest.status, 403)
  assert.equal(disabledDest.canReply, false)
  assert.equal(disabledDest.readOnlyReason, "destination_disabled")

  assert.equal(providerCalled, 0, "Provider sendReply must never be called for read-only states")
})

test("4. Rate limits (429 + Retry-After) are handled gracefully in feed aggregation and replies", async () => {
  // 4a. YouTube 429 during aggregation does not break Twitch messages
  const ytRateLimitedFetch = async (url) => {
    const href = String(url)
    if (href.includes("/liveChat/messages")) {
      return jsonResponse(
        { error: { code: 429, message: "Rate limit exceeded" } },
        429,
        { "retry-after": "25" },
      )
    }
    return jsonResponse({ items: [] }, 200)
  }

  const feed = await aggregateUnifiedChat({
    userId: USER_A,
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    liveChatIds: { dest_yt_a: "live_chat_123" },
    fetchImpl: ytRateLimitedFetch,
    adapters: {
      youtube: youtubeChatAdapter,
      twitch: {
        ...twitchChatAdapter,
        async fetchMessages() {
          return {
            messages: [
              makeMsg({
                source: "twitch",
                externalMessageId: "tw_ok_1",
                message: "Twitch is still healthy!",
              }),
            ],
            nextPollMs: 4000,
          }
        },
      },
    },
    nowMs: NOW_MS,
  })

  assert.equal(feed.messages.length, 1)
  assert.equal(feed.messages[0].source, "twitch")
  assert.equal(feed.errors.length, 1)
  assert.equal(feed.errors[0].code, "rate_limited")
  assert.equal(feed.errors[0].status, 429)
  assert.equal(feed.errors[0].retryAfterMs, 25000)
  assert.ok(feed.nextPollMs >= 25000)

  // 4b. Twitch 429 during reply routing
  const twRateLimitedFetch = async () =>
    jsonResponse({ status: 429, message: "Too Many Requests" }, 429, { "retry-after": "12" })

  const reply = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_tw_a",
    message: "Slow mode test",
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    fetchImpl: twRateLimitedFetch,
    nowMs: NOW_MS,
  })

  assert.equal(reply.ok, false)
  assert.equal(reply.status, 429)
  assert.equal(reply.code, "rate_limited")
  assert.equal(reply.retryAfterMs, 12000)
})

test("5. Expired authorization is caught both pre-flight and on provider 401 responses", async () => {
  // 5a. Pre-flight expired expiresAt
  const expiredAccounts = [{ ...FIXTURE_ACCOUNTS[0], expiresAt: PAST_EXPIRES_AT }]
  const preflight = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_yt_a",
    message: "Will not send",
    destinations: FIXTURE_DESTINATIONS,
    accounts: expiredAccounts,
    nowMs: NOW_MS,
  })
  assert.equal(preflight.ok, false)
  assert.equal(preflight.status, 401)
  assert.equal(preflight.canReply, false)
  assert.equal(preflight.readOnlyReason, "token_expired")
  assert.equal(preflight.code, "auth_expired")

  // 5b. Runtime 401 from YouTube API during reply
  const unauthorizedFetch = async () =>
    jsonResponse({ error: { code: 401, message: "Invalid Credentials" } }, 401)

  const runtime401 = await routeChatReply({
    userId: USER_A,
    destinationId: "dest_yt_a",
    liveChatId: "live_chat_123",
    message: "Token revoked mid-stream",
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    fetchImpl: unauthorizedFetch,
    nowMs: NOW_MS,
  })
  assert.equal(runtime401.ok, false)
  assert.equal(runtime401.status, 401)
  assert.equal(runtime401.canReply, false)
  assert.equal(runtime401.readOnlyReason, "token_expired")
  assert.equal(runtime401.code, "auth_expired")

  // 5c. Runtime 401 during feed aggregation marks destination token_expired
  const feed401 = await aggregateUnifiedChat({
    userId: USER_A,
    destinations: [FIXTURE_DESTINATIONS[0]],
    accounts: FIXTURE_ACCOUNTS,
    liveChatIds: { dest_yt_a: "live_chat_123" },
    fetchImpl: unauthorizedFetch,
    nowMs: NOW_MS,
  })
  assert.equal(feed401.errors.length, 1)
  assert.equal(feed401.errors[0].code, "auth_expired")
  assert.equal(feed401.destinations[0].canReply, false)
  assert.equal(feed401.destinations[0].readOnlyReason, "token_expired")
})

test("6. Cross-account isolation prevents User B from reading or replying to User A destinations", async () => {
  let providerCalls = 0
  const spyAdapters = {
    youtube: {
      ...youtubeChatAdapter,
      async fetchMessages() {
        providerCalls += 1
        return { messages: [makeMsg({ source: "youtube", externalMessageId: "leak" })] }
      },
      async sendReply() {
        providerCalls += 1
        return { ok: true, status: 200 }
      },
    },
    twitch: {
      ...twitchChatAdapter,
      async fetchMessages() {
        providerCalls += 1
        return { messages: [makeMsg({ source: "twitch", externalMessageId: "leak" })] }
      },
      async sendReply() {
        providerCalls += 1
        return { ok: true, status: 200 }
      },
    },
  }

  // User B tries to aggregate using dataset containing User A's destinations & accounts
  const feedB = await aggregateUnifiedChat({
    userId: USER_B,
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(feedB.destinations.length, 0)
  assert.equal(feedB.messages.length, 0)

  // User B tries to send a reply to User A's YouTube destination
  const replyB = await routeChatReply({
    userId: USER_B,
    destinationId: "dest_yt_a",
    message: "Hijack attempt",
    destinations: FIXTURE_DESTINATIONS,
    accounts: FIXTURE_ACCOUNTS,
    adapters: spyAdapters,
    nowMs: NOW_MS,
  })
  assert.equal(replyB.ok, false)
  assert.equal(replyB.status, 404)
  assert.equal(replyB.code, "not_found")
  assert.equal(replyB.canReply, false)
  assert.equal(providerCalls, 0, "Cross-account access must never invoke provider APIs")
})

test("7. Strict XSS/HTML sanitization neutralizes script, event handlers, URIs, control/BiDi chars, and enforces length caps", () => {
  const xssScript = sanitizeChatMessage('<script>alert("xss")</script>Hello <b>World</b>!')
  assert.equal(xssScript.includes("<script"), false)
  assert.equal(xssScript.includes("alert"), false)
  assert.equal(xssScript.includes("<b>"), false)
  assert.equal(xssScript, "Hello World!")

  const imgPayload = sanitizeChatMessage('<img src=x onerror="fetch(1)">Click <svg onload=evil()>ok</svg>')
  assert.equal(imgPayload.includes("<img"), false)
  assert.equal(imgPayload.includes("onerror"), false)
  assert.equal(imgPayload.includes("<svg"), false)
  assert.equal(imgPayload, "Click")

  const uriPayload = sanitizeChatMessage("Visit javascript:alert(1) or vbscript:msgbox(1) now")
  assert.equal(uriPayload.toLowerCase().includes("javascript:"), false)
  assert.equal(uriPayload.toLowerCase().includes("vbscript:"), false)

  const unclosedTag = sanitizeChatMessage("hi <img src=x onerror=alert(1)")
  assert.equal(unclosedTag.includes("<"), false)
  assert.equal(unclosedTag.includes("&lt;"), true)

  const controlAndBidi = sanitizeChatMessage("safe\u0000\u001B\u202Etext\nline2")
  assert.equal(controlAndBidi, "safetext line2")

  const overlong = sanitizeChatMessage("a".repeat(MAX_CHAT_MESSAGE_LENGTH + 150))
  assert.equal(overlong.length, MAX_CHAT_MESSAGE_LENGTH)

  assert.equal(sanitizeAuthorName("<script>x</script>"), "Viewer")
  assert.equal(sanitizeAuthorName("<b>Creator</b>"), "Creator")

  const emptyAfterSanitize = sanitizeReplyInput("<script>alert(1)</script>")
  assert.equal(emptyAfterSanitize.ok, false)

  const validReply = sanitizeReplyInput("  Thanks for watching!\u0000  ")
  assert.equal(validReply.ok, true)
  if (validReply.ok) {
    assert.equal(validReply.text, "Thanks for watching!")
  }
})
