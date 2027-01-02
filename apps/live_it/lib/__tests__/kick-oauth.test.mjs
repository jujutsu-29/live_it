import assert from "node:assert/strict"
import test from "node:test"
import {
  KICK_DEFAULT_RTMP_URL,
  KICK_OAUTH_PROVIDER,
  KICK_OAUTH_SCOPE,
  KICK_PKCE_COOKIE,
  KICK_STATE_COOKIE,
  KickApiError,
  buildKickAuthUrl,
  derivePkceChallenge,
  exchangeKickCode,
  fetchKickStreamKey,
  fetchKickUser,
  generatePkceVerifier,
  getKickCallbackUrl,
  isKickOAuthConfigured,
} from "../kick.ts"

const originalEnv = { ...process.env }

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key]
  }
  Object.assign(process.env, originalEnv)
}

test("exports expected Kick OAuth 2.1 constants and PKCE S256 challenge", () => {
  assert.equal(KICK_OAUTH_PROVIDER, "kick-live")
  assert.equal(KICK_OAUTH_SCOPE, "user:read channel:read streamkey:read")
  assert.equal(KICK_STATE_COOKIE, "kick_oauth_state")
  assert.equal(KICK_PKCE_COOKIE, "kick_oauth_verifier")
  assert.ok(KICK_DEFAULT_RTMP_URL.startsWith("rtmps://"))

  const verifier = generatePkceVerifier()
  assert.ok(verifier.length >= 40)
  // RFC 7636 known test vector
  assert.equal(
    derivePkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  )
})

test("isKickOAuthConfigured reflects KICK_CLIENT_ID and KICK_CLIENT_SECRET", () => {
  try {
    delete process.env.KICK_CLIENT_ID
    delete process.env.KICK_CLIENT_SECRET
    assert.equal(isKickOAuthConfigured(), false)

    process.env.KICK_CLIENT_ID = "kick_client_123"
    assert.equal(isKickOAuthConfigured(), false)

    process.env.KICK_CLIENT_SECRET = "kick_secret_456"
    assert.equal(isKickOAuthConfigured(), true)
  } finally {
    restoreEnv()
  }
})

test("buildKickAuthUrl constructs valid OAuth 2.1 PKCE authorize URL", () => {
  try {
    process.env.KICK_CLIENT_ID = "kick_client_abc"
    process.env.KICK_CLIENT_SECRET = "kick_secret_xyz"

    assert.equal(
      getKickCallbackUrl("https://permarelay.co.in"),
      "https://permarelay.co.in/api/oauth/kick/callback",
    )

    const url = new URL(
      buildKickAuthUrl({
        origin: "https://permarelay.co.in",
        state: "state_123",
        codeChallenge: "challenge_abc",
      }),
    )
    assert.equal(url.origin, "https://id.kick.com")
    assert.equal(url.pathname, "/oauth/authorize")
    assert.equal(url.searchParams.get("client_id"), "kick_client_abc")
    assert.equal(url.searchParams.get("response_type"), "code")
    assert.equal(url.searchParams.get("scope"), KICK_OAUTH_SCOPE)
    assert.equal(url.searchParams.get("state"), "state_123")
    assert.equal(url.searchParams.get("code_challenge"), "challenge_abc")
    assert.equal(url.searchParams.get("code_challenge_method"), "S256")
  } finally {
    restoreEnv()
  }
})

test("exchangeKickCode posts PKCE code_verifier and never logs secrets on failure", async () => {
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  const logged = []
  console.error = (...args) => logged.push(JSON.stringify(args))

  try {
    process.env.KICK_CLIENT_ID = "kick_cid"
    process.env.KICK_CLIENT_SECRET = "super_secret_kick_val"

    let capturedBody = ""
    globalThis.fetch = async (_url, init) => {
      capturedBody = String(init?.body ?? "")
      return new Response(
        JSON.stringify({
          access_token: "kick_access_tok",
          refresh_token: "kick_refresh_tok",
          expires_in: 7200,
          token_type: "Bearer",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }

    const tokens = await exchangeKickCode({
      code: "auth_code_99",
      origin: "https://permarelay.co.in",
      codeVerifier: "verifier_secret_99",
    })
    assert.equal(tokens.access_token, "kick_access_tok")
    assert.ok(capturedBody.includes("code_verifier=verifier_secret_99"))
    assert.ok(capturedBody.includes("grant_type=authorization_code"))

    // Failure path logs sanitized error without secrets
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ error: "invalid_grant", error_description: "Code expired" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      )

    await assert.rejects(
      () =>
        exchangeKickCode({
          code: "bad_code_secret",
          origin: "https://permarelay.co.in",
          codeVerifier: "verifier_secret_99",
        }),
      (err) => err instanceof KickApiError && err.code === "oauth_failed",
    )

    const allLogs = logged.join("\n")
    assert.ok(!allLogs.includes("super_secret_kick_val"))
    assert.ok(!allLogs.includes("verifier_secret_99"))
    assert.ok(!allLogs.includes("bad_code_secret"))
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
    restoreEnv()
  }
})

test("fetchKickUser and fetchKickStreamKey parse payloads and never log stream keys", async () => {
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  const logged = []
  console.error = (...args) => logged.push(JSON.stringify(args))

  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes("/users")) {
        return new Response(
          JSON.stringify({
            data: [{ user_id: 262331, name: "RajLive", username: "rajlive" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      assert.ok(String(url).endsWith("/public/v1/channels"))
      return new Response(
        JSON.stringify({
          data: [
            {
              broadcaster_user_id: 262331,
              slug: "rajlive",
              stream: {
                url: "rtmps://stream.kick.com/app",
                key: "sk_live_kick_secret_123",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }

    const user = await fetchKickUser("tok_123")
    assert.equal(user.id, "262331")
    assert.equal(user.username, "rajlive")

    const stream = await fetchKickStreamKey("tok_123")
    assert.equal(stream.streamKey, "sk_live_kick_secret_123")
    assert.equal(stream.rtmpUrl, "rtmps://stream.kick.com/app")

    // Missing stream key maps to stream_key_failed
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })

    await assert.rejects(
      () => fetchKickStreamKey("tok_123"),
      (err) => err instanceof KickApiError && err.code === "stream_key_failed",
    )

    assert.ok(!logged.join("\n").includes("sk_live_kick_secret_123"))
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
  }
})
