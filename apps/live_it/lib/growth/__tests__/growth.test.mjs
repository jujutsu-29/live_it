import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"

// Resolve extensionless relative TypeScript imports under Node 24+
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

const {
  PLAN_ENTITLEMENTS,
  canRemoveBranding,
  comparePlans,
  evaluatePlanQuota,
  formatStorageBytes,
  getPlanEntitlements,
  listPlans,
} = await import("../plans.ts")

const {
  createReminderSchema,
  dedupeReminderEmails,
  generateReminderIcs,
  isValidEmail,
  isValidSlug,
  normalizeSlug,
  shouldShowBranding,
} = await import("../share-page.ts")

const {
  computeStripeWebhookSignature,
  createBillingPortalSessionContract,
  createCheckoutSessionContract,
  createInMemoryBillingSyncStore,
  syncSubscriptionPlanEvent,
  verifyStripeWebhookSignature,
} = await import("../billing-contract.ts")

const {
  buildSharePageReminderEmailContent,
  escapeHtml,
  sendSharePageReminderEmail,
} = await import("../reminder-email.ts")

test("plan entitlements scale monotonically across Free, Creator, and Pro Studio", () => {
  const plans = listPlans()
  assert.deepEqual(
    plans.map((p) => p.id),
    ["free", "creator", "pro_studio"],
  )
  assert.ok(comparePlans("free", "creator") < 0)
  assert.ok(comparePlans("creator", "pro_studio") < 0)

  assert.equal(canRemoveBranding("free"), false)
  assert.equal(canRemoveBranding("creator"), true)
  assert.equal(canRemoveBranding("pro_studio"), true)

  assert.equal(PLAN_ENTITLEMENTS.free.maxVideos, 10)
  assert.equal(PLAN_ENTITLEMENTS.free.maxConcurrentChannels, 1)
  assert.equal(PLAN_ENTITLEMENTS.creator.maxMultistreamDestinations, 2)
  assert.equal(PLAN_ENTITLEMENTS.pro_studio.maxConcurrentChannels, 3)
  assert.equal(PLAN_ENTITLEMENTS.pro_studio.maxMultistreamDestinations, 5)
  assert.equal(PLAN_ENTITLEMENTS.pro_studio.maxResolution, "1080p")
  assert.ok(PLAN_ENTITLEMENTS.pro_studio.monthlyAiCredits > PLAN_ENTITLEMENTS.creator.monthlyAiCredits)
  assert.equal(getPlanEntitlements("unknown_plan").id, "free")
  assert.equal(formatStorageBytes(PLAN_ENTITLEMENTS.pro_studio.storageQuotaBytes), "500 GB")
})

test("evaluatePlanQuota enforces per-tier limits", () => {
  const freeDestOk = evaluatePlanQuota("free", "multistreamDestinations", 0, 1)
  assert.equal(freeDestOk.ok, true)

  const freeDestBlocked = evaluatePlanQuota("free", "multistreamDestinations", 1, 1)
  assert.equal(freeDestBlocked.ok, false)
  assert.equal(freeDestBlocked.code, "PLAN_DESTINATION_LIMIT")

  const creatorDestOk = evaluatePlanQuota("creator", "multistreamDestinations", 1, 1)
  assert.equal(creatorDestOk.ok, true)

  const creatorDestBlocked = evaluatePlanQuota("creator", "multistreamDestinations", 2, 1)
  assert.equal(creatorDestBlocked.ok, false)
  assert.equal(creatorDestBlocked.code, "PLAN_DESTINATION_LIMIT")

  const freeBitrateBlocked = evaluatePlanQuota("free", "bitrateKbps", 0, 6000)
  assert.equal(freeBitrateBlocked.ok, false)
  assert.equal(freeBitrateBlocked.code, "PLAN_BITRATE_LIMIT")

  const proBitrateOk = evaluatePlanQuota("pro_studio", "bitrateKbps", 0, 8000)
  assert.equal(proBitrateOk.ok, true)
})

test("shouldShowBranding always shows badge on Free and respects toggle on paid tiers", () => {
  assert.equal(shouldShowBranding({ hideBranding: true }, "free"), true)
  assert.equal(shouldShowBranding({ hideBranding: false }, "free"), true)
  assert.equal(shouldShowBranding({ hideBranding: true }, "creator"), false)
  assert.equal(shouldShowBranding({ hideBranding: false }, "creator"), true)
  assert.equal(shouldShowBranding({ hideBranding: true }, "pro_studio"), false)
})

test("slug normalization and validation", () => {
  assert.equal(normalizeSlug("  Late Night Lo-Fi!! "), "late-night-lo-fi")
  assert.equal(isValidSlug("late-night-lo-fi"), true)
  assert.equal(isValidSlug("ab"), false)
  assert.equal(isValidSlug("-bad-slug"), false)
  assert.equal(isValidSlug("Bad_Slug"), false)
})

test("generateReminderIcs produces valid escaped RFC 5545 calendar output", () => {
  const ics = generateReminderIcs({
    slug: "studio-launch",
    title: "Launch Day, Q&A; Live",
    description: "Line one\nLine two, welcome!",
    scheduledAt: "2026-07-01T18:00:00.000Z",
    durationMinutes: 90,
    watchUrl: "https://example.com/watch/studio-launch",
    now: new Date("2026-06-30T12:00:00.000Z"),
  })

  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"))
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"))
  assert.ok(ics.includes("UID:studio-launch@permarelay.app\r\n"))
  assert.ok(ics.includes("DTSTAMP:20260630T120000Z\r\n"))
  assert.ok(ics.includes("DTSTART:20260701T180000Z\r\n"))
  assert.ok(ics.includes("DTEND:20260701T193000Z\r\n"))
  assert.ok(ics.includes("SUMMARY:Launch Day\\, Q&A\\; Live\r\n"))
  assert.ok(ics.includes("Line one\\nLine two\\, welcome!"))
  assert.ok(ics.includes("URL:https://example.com/watch/studio-launch\r\n"))
  assert.ok(ics.includes("TRIGGER:-PT15M\r\n"))
})

test("reminder email validation and deduplication", () => {
  assert.equal(isValidEmail("viewer@example.com"), true)
  assert.equal(isValidEmail("not-an-email"), false)
  assert.equal(isValidEmail("missing@tld"), false)

  const parsed = createReminderSchema.safeParse({ email: "  Alice@Example.COM " })
  assert.equal(parsed.success, true)
  assert.equal(parsed.data.email, "alice@example.com")

  const existing = ["alice@example.com"]
  const dup = dedupeReminderEmails(existing, "ALICE@example.com")
  assert.equal(dup.valid, true)
  assert.equal(dup.duplicate, true)

  const fresh = dedupeReminderEmails(existing, "bob@example.com")
  assert.equal(fresh.valid, true)
  assert.equal(fresh.duplicate, false)
  assert.equal(fresh.email, "bob@example.com")

  const bad = dedupeReminderEmails(existing, "bad-email")
  assert.equal(bad.valid, false)
})

test("Stripe webhook HMAC-SHA256 verification checks signature, payload, secret, and replay window", () => {
  const secret = "whsec_test_12345"
  const nowSeconds = 1750000000
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" })
  const sig = computeStripeWebhookSignature(payload, nowSeconds, secret)
  const header = `t=${nowSeconds},v1=${sig}`

  const ok = verifyStripeWebhookSignature({
    payload,
    signatureHeader: header,
    secret,
    nowSeconds: nowSeconds + 30,
  })
  assert.equal(ok.ok, true)

  const tampered = verifyStripeWebhookSignature({
    payload: `${payload} `,
    signatureHeader: header,
    secret,
    nowSeconds: nowSeconds + 30,
  })
  assert.equal(tampered.ok, false)

  const wrongSecret = verifyStripeWebhookSignature({
    payload,
    signatureHeader: header,
    secret: "whsec_other",
    nowSeconds: nowSeconds + 30,
  })
  assert.equal(wrongSecret.ok, false)

  const expired = verifyStripeWebhookSignature({
    payload,
    signatureHeader: header,
    secret,
    nowSeconds: nowSeconds + 600,
    toleranceSeconds: 300,
  })
  assert.equal(expired.ok, false)

  const malformed = verifyStripeWebhookSignature({
    payload,
    signatureHeader: "invalid-header",
    secret,
    nowSeconds,
  })
  assert.equal(malformed.ok, false)
})

test("checkout and portal contracts run cleanly in mock mode without Stripe credentials", () => {
  const env = {}
  const checkout = createCheckoutSessionContract({
    userId: "user_123456",
    planId: "creator",
    successUrl: "https://app.example.com/growth",
    cancelUrl: "https://app.example.com/pricing",
    env,
  })
  assert.equal(checkout.mode, "mock")
  assert.ok(checkout.url.includes("plan=creator"))

  const portal = createBillingPortalSessionContract({
    userId: "user_123456",
    returnUrl: "https://app.example.com/growth",
    env,
  })
  assert.equal(portal.mode, "mock")
  assert.ok(portal.url.includes("portal_session="))
})

test("syncSubscriptionPlanEvent handles upgrade, idempotency, and downgrade cleanly", async () => {
  const store = createInMemoryBillingSyncStore()
  const env = {
    STRIPE_PRICE_CREATOR_MONTHLY: "price_creator_live",
    STRIPE_PRICE_PRO_STUDIO_MONTHLY: "price_pro_live",
  }

  // Upgrade Free -> Creator via checkout.session.completed
  const upgradeCreator = await syncSubscriptionPlanEvent(
    {
      id: "evt_upgrade_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "sub_001",
          customer: "cus_001",
          status: "active",
          metadata: { userId: "user_abc", planId: "creator" },
        },
      },
    },
    store,
    env,
  )
  assert.equal(upgradeCreator.handled, true)
  assert.equal(upgradeCreator.previousPlanId, "free")
  assert.equal(upgradeCreator.nextPlanId, "creator")

  // Duplicate replay of same event ID must be a no-op
  const duplicate = await syncSubscriptionPlanEvent(
    {
      id: "evt_upgrade_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "sub_001",
          customer: "cus_001",
          status: "active",
          metadata: { userId: "user_abc", planId: "creator" },
        },
      },
    },
    store,
    env,
  )
  assert.equal(duplicate.handled, false)
  assert.equal(duplicate.duplicate, true)

  // Upgrade Creator -> Pro Studio via price ID
  const upgradePro = await syncSubscriptionPlanEvent(
    {
      id: "evt_upgrade_2",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_001",
          customer: "cus_001",
          status: "active",
          metadata: { userId: "user_abc" },
          items: { data: [{ price: { id: "price_pro_live" } }] },
        },
      },
    },
    store,
    env,
  )
  assert.equal(upgradePro.handled, true)
  assert.equal(upgradePro.previousPlanId, "creator")
  assert.equal(upgradePro.nextPlanId, "pro_studio")

  // Downgrade Pro Studio -> Free on cancellation
  const cancel = await syncSubscriptionPlanEvent(
    {
      id: "evt_cancel_1",
      type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_001",
          customer: "cus_001",
          status: "canceled",
          metadata: { userId: "user_abc" },
        },
      },
    },
    store,
    env,
  )
  assert.equal(cancel.handled, true)
  assert.equal(cancel.previousPlanId, "pro_studio")
  assert.equal(cancel.nextPlanId, "free")
  assert.equal(store.subscriptions.get("user_abc")?.planId, "free")
})

test("sendSharePageReminderEmail returns unconfigured result cleanly when RESEND_API_KEY is unset", async () => {
  let called = false
  const result = await sendSharePageReminderEmail(
    {
      to: "viewer@example.com",
      title: "Studio Launch",
      scheduledAt: "2026-07-01T18:00:00.000Z",
      durationMinutes: 60,
      watchUrl: "https://permarelay.co.in/watch/studio-launch",
      icsUrl: "https://permarelay.co.in/api/share-pages/studio-launch/ics",
    },
    {
      env: {},
      fetchImpl: async () => {
        called = true
        throw new Error("should not call fetch")
      },
    },
  )

  assert.equal(called, false)
  assert.equal(result.sent, false)
  assert.equal(result.provider, "unconfigured")
  assert.ok(result.reason?.includes("RESEND_API_KEY"))
})

test("sendSharePageReminderEmail posts escaped HTML and plain-text payload to Resend", async () => {
  let capturedUrl = ""
  let capturedInit = null

  const result = await sendSharePageReminderEmail(
    {
      to: "viewer@example.com",
      title: `<script>alert("xss")</script> & Live`,
      scheduledAt: "2026-07-01T18:00:00.000Z",
      durationMinutes: 45,
      watchUrl: `https://permarelay.co.in/watch/launch?ref=a&b=c`,
      icsUrl: `https://permarelay.co.in/api/share-pages/launch/ics?x=1&y=2`,
    },
    {
      env: {
        RESEND_API_KEY: "re_test_key",
        RESEND_FROM_EMAIL: "Live Studio <alerts@example.com>",
      },
      fetchImpl: async (url, init) => {
        capturedUrl = String(url)
        capturedInit = init
        return new Response(JSON.stringify({ id: "email_123" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      },
    },
  )

  assert.equal(result.sent, true)
  assert.equal(result.provider, "resend")
  assert.equal(result.messageId, "email_123")
  assert.equal(capturedUrl, "https://api.resend.com/emails")
  assert.equal(capturedInit.method, "POST")
  assert.equal(capturedInit.headers.Authorization, "Bearer re_test_key")

  const body = JSON.parse(capturedInit.body)
  assert.equal(body.from, "Live Studio <alerts@example.com>")
  assert.deepEqual(body.to, ["viewer@example.com"])
  assert.ok(body.text.includes("https://permarelay.co.in/watch/launch?ref=a&b=c"))
  assert.ok(body.text.includes("https://permarelay.co.in/api/share-pages/launch/ics?x=1&y=2"))
  assert.ok(!body.html.includes("<script>"))
  assert.ok(body.html.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; Live"))
  assert.ok(body.html.includes("https://permarelay.co.in/watch/launch?ref=a&amp;b=c"))
  assert.ok(body.html.includes("https://permarelay.co.in/api/share-pages/launch/ics?x=1&amp;y=2"))
})

test("buildSharePageReminderEmailContent escapes single quotes and handles default sender", async () => {
  assert.equal(escapeHtml(`a'b"c<d>e&f`), "a&#39;b&quot;c&lt;d&gt;e&amp;f")

  const content = buildSharePageReminderEmailContent({
    to: "viewer@example.com",
    title: "Creator's Live Q&A",
    scheduledAt: "2026-07-01T18:00:00.000Z",
    durationMinutes: 30,
    watchUrl: "https://permarelay.co.in/watch/qa",
    icsUrl: "https://permarelay.co.in/api/share-pages/qa/ics",
  })
  assert.ok(content.html.includes("Creator&#39;s Live Q&amp;A"))

  let sentFrom = ""
  const res = await sendSharePageReminderEmail(
    {
      to: "viewer@example.com",
      title: "Default From Test",
      scheduledAt: "2026-07-01T18:00:00.000Z",
      durationMinutes: 30,
      watchUrl: "https://permarelay.co.in/watch/default",
      icsUrl: "https://permarelay.co.in/api/share-pages/default/ics",
    },
    {
      env: { RESEND_API_KEY: "re_test_key" },
      fetchImpl: async (_url, init) => {
        sentFrom = JSON.parse(init.body).from
        return new Response("bad gateway", { status: 502 })
      },
    },
  )
  assert.equal(sentFrom, "PermaRelay <noreply@permarelay.co.in>")
  assert.equal(res.sent, false)
  assert.equal(res.provider, "resend")
  assert.equal(res.reason, "Email provider returned HTTP 502.")
})
