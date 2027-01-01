import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

// Resolve extensionless relative TypeScript imports and mock `@liveit/db` under Node 24+
const dbMockState = {
  activeStreamsByUser: new Map(),
  videoCountByUser: new Map(),
}

globalThis.__channelQuotaTestDbMock = dbMockState

const dbMockSource = `
export const db = {
  video: {
    async count({ where }) {
      const state = globalThis.__channelQuotaTestDbMock;
      if (where?.status === "streaming" && where?.userId) {
        return state.activeStreamsByUser.get(where.userId) ?? 0;
      }
      if (where?.status === "streaming") {
        let total = 0;
        for (const v of state.activeStreamsByUser.values()) total += v;
        return total;
      }
      return state.videoCountByUser.get(where?.userId) ?? 0;
    },
  },
};
`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@liveit/db") {
      return {
        url: `data:text/javascript;base64,${Buffer.from(dbMockSource).toString("base64")}`,
        shortCircuit: true,
      }
    }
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

const { assertStreamStartQuota } = await import("../quotas.ts")
const {
  FREE_STREAM_MINUTES_LIMIT,
  LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB,
  assertChannelStreamingQuota,
  buildChannelQuotaKeys,
  createInMemoryChannelQuotaStore,
  estimateOutboundTransferGb,
  getChannelQuotaStatus,
  getCurrentMonthKey,
  hashStreamKey,
  recordStreamUsageAndCheckLimit,
} = await import("../channel-quotas.ts")

function createFetchSpy() {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null })
    return { ok: true, status: 200 }
  }
  return { calls, fetchImpl }
}

test("global 5-stream cap is removed so 6+ distinct users can stream concurrently", async () => {
  dbMockState.activeStreamsByUser.clear()
  // Simulate 5 active streams from 5 distinct users
  for (let i = 1; i <= 5; i++) {
    dbMockState.activeStreamsByUser.set(`user_${i}`, 1)
  }

  // 6th and 7th distinct users must be allowed
  const user6 = await assertStreamStartQuota("user_6")
  assert.equal(user6.ok, true)

  dbMockState.activeStreamsByUser.set("user_6", 1)
  const user7 = await assertStreamStartQuota("user_7")
  assert.equal(user7.ok, true)

  // Per-user concurrency limit (1) is still enforced
  const dupUser1 = await assertStreamStartQuota("user_1")
  assert.equal(dupUser1.ok, false)
  assert.equal(dupUser1.code, "USER_CONCURRENT_STREAM_LIMIT")
})

test("multi-account abuse: Email #1 exhausts YT Channel #5 free minutes -> Email #2 is BLOCKED and alerted", async () => {
  const store = createInMemoryChannelQuotaStore()
  const { calls, fetchImpl } = createFetchSpy()
  const env = { RESEND_API_KEY: "re_test_key", FREE_STREAM_MINUTES_LIMIT: "600" }
  const now = new Date("2027-01-15T10:00:00.000Z")

  const usage = await recordStreamUsageAndCheckLimit({
    userId: "user_email_1",
    userEmail: "one@example.com",
    youtubeChannelId: "UC_CHANNEL_5",
    planId: "free",
    minutes: 600,
    bitrateMbps: 4.5,
    store,
    env,
    now,
    fetchImpl,
  })
  assert.equal(usage.shouldStopStream, true)
  assert.equal(usage.reason, "FREE_QUOTA_EXHAUSTED")
  assert.equal(usage.remainingMinutes, 0)
  assert.equal(usage.emailNotified, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, "https://api.resend.com/emails")
  assert.equal(calls[0].body.to, "one@example.com")

  // Different user connects the same YouTube channel -> BLOCKED
  const check = await assertChannelStreamingQuota({
    userId: "user_email_2",
    userEmail: "two@example.com",
    youtubeChannelId: "UC_CHANNEL_5",
    planId: "free",
    store,
    env,
    now: new Date("2027-01-15T11:00:00.000Z"),
    fetchImpl,
  })
  assert.equal(check.ok, false)
  assert.equal(check.code, "FREE_QUOTA_EXHAUSTED")
  assert.equal(check.upgradeRequired, true)
  assert.equal(check.remainingMinutes, 0)
  // Deduplicated within cooldown window for the same exhausted channel key
  assert.equal(check.emailNotified, false)
  assert.equal(calls.length, 1)
})

test("manual stream-key bypass: Email #2 pastes Channel #5 raw stream key -> BLOCKED via SHA-256 hash without storing raw key", async () => {
  const store = createInMemoryChannelQuotaStore()
  const { fetchImpl } = createFetchSpy()
  const rawKey = "  LIVE-SECRET-KEY-9876-ABCD  "
  const expectedHash = hashStreamKey(rawKey)
  assert.equal(expectedHash, hashStreamKey("live-secret-key-9876-abcd"))

  const keys = buildChannelQuotaKeys({ rawStreamKey: rawKey })
  assert.deepEqual(keys, [`streamkey:${expectedHash}`])

  await recordStreamUsageAndCheckLimit({
    userId: "user_email_1",
    userEmail: "one@example.com",
    rawStreamKey: rawKey,
    planId: "free",
    minutes: 600,
    store,
    env: { FREE_STREAM_MINUTES_LIMIT: "600" },
    fetchImpl,
  })

  // Ensure raw stream key is NEVER stored anywhere in the quota store
  for (const key of store.usage.keys()) {
    assert.equal(key.includes("live-secret-key"), false)
    assert.equal(key.includes("LIVE-SECRET-KEY"), false)
  }

  // Second account pastes the same raw stream key (different casing/whitespace)
  const check = await assertChannelStreamingQuota({
    userId: "user_email_2",
    userEmail: "two@example.com",
    rawStreamKey: "live-secret-key-9876-abcd",
    planId: "free",
    store,
    env: { FREE_STREAM_MINUTES_LIMIT: "600" },
    fetchImpl,
  })
  assert.equal(check.ok, false)
  assert.equal(check.code, "FREE_QUOTA_EXHAUSTED")
  assert.equal(check.upgradeRequired, true)
  assert.equal(check.remainingMinutes, 0)
})

test("paid Creator subscription unlocks streaming on a channel whose free trial was exhausted", async () => {
  const store = createInMemoryChannelQuotaStore()
  const { fetchImpl } = createFetchSpy()

  await recordStreamUsageAndCheckLimit({
    userId: "user_email_1",
    youtubeChannelId: "UC_CHANNEL_5",
    rawStreamKey: "key-channel-5",
    planId: "free",
    minutes: 600,
    store,
    env: { FREE_STREAM_MINUTES_LIMIT: "600" },
    fetchImpl,
  })

  const creatorCheck = await assertChannelStreamingQuota({
    userId: "user_email_2",
    youtubeChannelId: "UC_CHANNEL_5",
    rawStreamKey: "key-channel-5",
    planId: "creator",
    store,
    env: { FREE_STREAM_MINUTES_LIMIT: "600", CREATOR_MONTHLY_MINUTES_LIMIT: "45000" },
    fetchImpl,
  })
  assert.equal(creatorCheck.ok, true)
  assert.equal(creatorCheck.planId, "creator")
  assert.equal(creatorCheck.remainingMinutes, 45000)

  const status = await getChannelQuotaStatus({
    userId: "user_email_2",
    youtubeChannelId: "UC_CHANNEL_5",
    planId: "creator",
    store,
  })
  assert.equal(status.isFreeTier, false)
  assert.equal(status.upgradeRequired, false)
  assert.equal(status.remainingMinutes, 45000)
})

test("active free stream hitting 0 remaining minutes returns shouldStopStream=true with deduplicated email alert", async () => {
  const store = createInMemoryChannelQuotaStore()
  const { calls, fetchImpl } = createFetchSpy()
  const env = { RESEND_API_KEY: "re_test_key", FREE_STREAM_MINUTES_LIMIT: "600" }
  const now = new Date("2027-01-16T08:00:00.000Z")

  const step1 = await recordStreamUsageAndCheckLimit({
    userId: "user_active",
    userEmail: "active@example.com",
    youtubeChannelId: "UC_ACTIVE",
    planId: "free",
    minutes: 550,
    bitrateMbps: 4.5,
    store,
    env,
    now,
    fetchImpl,
  })
  assert.equal(step1.shouldStopStream, false)
  assert.equal(step1.remainingMinutes, 50)
  assert.equal(calls.length, 0)

  const step2 = await recordStreamUsageAndCheckLimit({
    userId: "user_active",
    userEmail: "active@example.com",
    youtubeChannelId: "UC_ACTIVE",
    planId: "free",
    minutes: 50,
    bitrateMbps: 4.5,
    store,
    env,
    now: new Date("2027-01-16T08:50:00.000Z"),
    fetchImpl,
  })
  assert.equal(step2.shouldStopStream, true)
  assert.equal(step2.remainingMinutes, 0)
  assert.equal(step2.emailNotified, true)
  assert.equal(calls.length, 1)

  // Duplicate tick should NOT resend alert
  const step3 = await recordStreamUsageAndCheckLimit({
    userId: "user_active",
    userEmail: "active@example.com",
    youtubeChannelId: "UC_ACTIVE",
    planId: "free",
    minutes: 5,
    bitrateMbps: 4.5,
    store,
    env,
    now: new Date("2027-01-16T08:55:00.000Z"),
    fetchImpl,
  })
  assert.equal(step3.shouldStopStream, true)
  assert.equal(step3.emailNotified, false)
  assert.equal(calls.length, 1)
})

test("Lightsail monthly transfer cap (2700 GB) pauses new free streams while allowing paid streams and alerts at 80%", async () => {
  const store = createInMemoryChannelQuotaStore()
  const { calls, fetchImpl } = createFetchSpy()
  const now = new Date("2027-01-20T12:00:00.000Z")
  const monthKey = getCurrentMonthKey(now)
  const env = {
    QUOTA_ALERT_WEBHOOK_URL: "https://hooks.example.com/alerts",
    LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB: "2700",
  }

  assert.equal(FREE_STREAM_MINUTES_LIMIT, 600)
  assert.equal(LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB, 2700)
  assert.equal(estimateOutboundTransferGb(8000, 1), 1)

  // Push usage to 85% -> triggers operator alert
  await store.incrementMonthlyTransfer(monthKey, 2300, now)
  const check85 = await assertChannelStreamingQuota({
    userId: "user_free_ok",
    planId: "free",
    store,
    env,
    now,
    fetchImpl,
  })
  assert.equal(check85.ok, true)
  assert.equal(check85.operatorAlertTriggered, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].body.level, "80")

  // Push usage past 2700 GB -> blocks free tier, allows paid tier
  await store.incrementMonthlyTransfer(monthKey, 500, now)
  const freeBlocked = await assertChannelStreamingQuota({
    userId: "user_free_blocked",
    planId: "free",
    store,
    env,
    now,
    fetchImpl,
  })
  assert.equal(freeBlocked.ok, false)
  assert.equal(freeBlocked.code, "LIGHTSAIL_TRANSFER_CAP_REACHED")
  assert.equal(freeBlocked.upgradeRequired, true)

  const paidAllowed = await assertChannelStreamingQuota({
    userId: "user_paid_ok",
    planId: "creator",
    store,
    env,
    now,
    fetchImpl,
  })
  assert.equal(paidAllowed.ok, true)
})
