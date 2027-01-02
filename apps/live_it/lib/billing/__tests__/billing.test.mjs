import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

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
  computeRazorpayWebhookSignature,
  computeStripeWebhookSignature,
  createCheckoutSession,
  createPortalSession,
  detectBillingMode,
  getExecutionMode,
  normalizeRazorpayWebhookEvent,
  normalizeStripeWebhookEvent,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} = await import("../providers.ts")

const {
  applyNormalizedBillingEvent,
  cancelUserSubscription,
  createInMemoryBillingStore,
  resolveEffectiveUserQuotas,
} = await import("../subscriptions.ts")

test("detectBillingMode safely defaults to test and respects BILLING_MODE and key prefixes", () => {
  assert.equal(detectBillingMode("razorpay", {}), "test")
  assert.equal(detectBillingMode("stripe", {}), "test")
  assert.equal(
    detectBillingMode("razorpay", { RAZORPAY_KEY_ID: "rzp_live_abc123" }),
    "live",
  )
  assert.equal(
    detectBillingMode("razorpay", { RAZORPAY_KEY_ID: "rzp_test_abc123" }),
    "test",
  )
  assert.equal(
    detectBillingMode("stripe", { STRIPE_SECRET_KEY: "sk_live_abc123" }),
    "live",
  )
  assert.equal(
    detectBillingMode("stripe", {
      BILLING_MODE: "test",
      STRIPE_SECRET_KEY: "sk_live_abc123",
    }),
    "test",
  )
  assert.equal(getExecutionMode("razorpay", {}), "mock")
  assert.equal(getExecutionMode("stripe", {}), "mock")
})

test("Razorpay X-Razorpay-Signature HMAC-SHA256 verification", () => {
  const secret = "rzp_whsec_test_999"
  const payload = JSON.stringify({
    event: "subscription.activated",
    payload: {
      subscription: {
        entity: {
          id: "sub_rzp_1",
          status: "active",
          plan_id: "plan_creator_inr",
          notes: { userId: "user_india", planId: "creator" },
        },
      },
    },
  })
  const validSig = computeRazorpayWebhookSignature(payload, secret)

  assert.equal(
    verifyRazorpayWebhookSignature({
      payload,
      signatureHeader: validSig,
      secret,
    }).ok,
    true,
  )
  assert.equal(
    verifyRazorpayWebhookSignature({
      payload: `${payload} `,
      signatureHeader: validSig,
      secret,
    }).ok,
    false,
  )
  assert.equal(
    verifyRazorpayWebhookSignature({
      payload,
      signatureHeader: validSig,
      secret: "wrong_secret",
    }).ok,
    false,
  )
  assert.equal(
    verifyRazorpayWebhookSignature({
      payload,
      signatureHeader: null,
      secret,
    }).ok,
    false,
  )
  assert.equal(
    verifyRazorpayWebhookSignature({
      payload,
      signatureHeader: validSig,
      secret: undefined,
    }).ok,
    false,
  )
})

test("Stripe Stripe-Signature HMAC-SHA256 verification checks replay window", () => {
  const secret = "whsec_stripe_test_123"
  const nowSeconds = 1750000000
  const payload = JSON.stringify({
    id: "evt_stripe_1",
    type: "checkout.session.completed",
  })
  const sig = computeStripeWebhookSignature(payload, nowSeconds, secret)
  const header = `t=${nowSeconds},v1=${sig}`

  assert.equal(
    verifyStripeWebhookSignature({
      payload,
      signatureHeader: header,
      secret,
      nowSeconds: nowSeconds + 60,
    }).ok,
    true,
  )
  assert.equal(
    verifyStripeWebhookSignature({
      payload,
      signatureHeader: header,
      secret,
      nowSeconds: nowSeconds + 600,
      toleranceSeconds: 300,
    }).ok,
    false,
  )
  assert.equal(
    verifyStripeWebhookSignature({
      payload: `${payload}!`,
      signatureHeader: header,
      secret,
      nowSeconds,
    }).ok,
    false,
  )
  assert.equal(
    verifyStripeWebhookSignature({
      payload,
      signatureHeader: "bad-format",
      secret,
      nowSeconds,
    }).ok,
    false,
  )
})

test("checkout and portal run deterministically in mock mode without provider secrets", async () => {
  const rzpCheckout = await createCheckoutSession(
    {
      userId: "u1",
      provider: "razorpay",
      planId: "creator",
      successUrl: "https://app.example.com/billing",
      cancelUrl: "https://app.example.com/billing?canceled=1",
    },
    {},
  )
  assert.equal(rzpCheckout.executionMode, "mock")
  assert.equal(rzpCheckout.mode, "test")
  assert.equal(rzpCheckout.currency, "INR")
  assert.equal(rzpCheckout.amount, 1499)
  assert.ok(rzpCheckout.url.includes("provider=razorpay"))

  const stripeCheckout = await createCheckoutSession(
    {
      userId: "u2",
      provider: "stripe",
      planId: "pro_studio",
      successUrl: "https://app.example.com/billing",
      cancelUrl: "https://app.example.com/billing?canceled=1",
    },
    {},
  )
  assert.equal(stripeCheckout.executionMode, "mock")
  assert.equal(stripeCheckout.currency, "USD")
  assert.equal(stripeCheckout.amount, 49)

  const portal = await createPortalSession(
    {
      userId: "u2",
      provider: "stripe",
      returnUrl: "https://app.example.com/billing",
    },
    {},
  )
  assert.equal(portal.executionMode, "mock")
  assert.ok(portal.url.includes("portal_session="))
})

test("duplicate webhook idempotency prevents double-processing for Razorpay and Stripe", async () => {
  const store = createInMemoryBillingStore()
  const rawBody = JSON.stringify({
    event: "subscription.activated",
    event_id: "evt_rzp_dup_1",
    payload: {
      subscription: {
        entity: {
          id: "sub_rzp_dup",
          customer_id: "cust_rzp_1",
          status: "active",
          current_start: 1750000000,
          current_end: 1752592000,
          notes: { userId: "creator_1", planId: "creator" },
        },
      },
    },
  })
  const parsed = JSON.parse(rawBody)
  const event = normalizeRazorpayWebhookEvent(rawBody, parsed, {})
  assert.ok(event)

  const first = await applyNormalizedBillingEvent(event, store, new Date(1750000000 * 1000))
  assert.equal(first.handled, true)
  assert.equal(first.nextPlanId, "creator")

  const second = await applyNormalizedBillingEvent(event, store, new Date(1750000000 * 1000))
  assert.equal(second.handled, false)
  assert.equal(second.duplicate, true)
})

test("subscription lifecycle handles upgrade, past_due grace, downgrade, and cancel without data loss", async () => {
  const store = createInMemoryBillingStore()
  const env = {
    STRIPE_PRICE_CREATOR_MONTHLY: "price_creator",
    STRIPE_PRICE_PRO_STUDIO_MONTHLY: "price_pro",
  }
  const t0 = new Date("2026-07-01T00:00:00.000Z")

  // Free defaults before subscribing
  const freeQuotas = await resolveEffectiveUserQuotas("user_life", store, t0)
  assert.equal(freeQuotas.planId, "free")
  assert.equal(freeQuotas.maxVideos, 10)
  assert.equal(freeQuotas.maxConcurrentChannels, 1)
  assert.equal(freeQuotas.preservesExistingData, true)

  // Upgrade Free -> Creator
  const creatorBody = JSON.stringify({
    id: "evt_s1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_1",
        subscription: "sub_s1",
        customer: "cus_s1",
        status: "active",
        current_period_start: Math.floor(t0.getTime() / 1000),
        current_period_end: Math.floor(new Date("2026-08-01T00:00:00.000Z").getTime() / 1000),
        metadata: { userId: "user_life", planId: "creator" },
      },
    },
  })
  const creatorEvent = normalizeStripeWebhookEvent(creatorBody, JSON.parse(creatorBody), env)
  assert.ok(creatorEvent)
  await applyNormalizedBillingEvent(creatorEvent, store, t0)

  const creatorQuotas = await resolveEffectiveUserQuotas("user_life", store, t0)
  assert.equal(creatorQuotas.planId, "creator")
  assert.equal(creatorQuotas.maxVideos, 50)
  assert.equal(creatorQuotas.maxConcurrentChannels, 1)
  assert.equal(creatorQuotas.removableBranding, true)

  // Upgrade Creator -> Pro Studio
  const proBody = JSON.stringify({
    id: "evt_s2",
    type: "customer.subscription.updated",
    data: {
      object: {
        id: "sub_s1",
        customer: "cus_s1",
        status: "active",
        items: { data: [{ price: { id: "price_pro" } }] },
        current_period_start: Math.floor(t0.getTime() / 1000),
        current_period_end: Math.floor(new Date("2026-08-01T00:00:00.000Z").getTime() / 1000),
      },
    },
  })
  const proEvent = normalizeStripeWebhookEvent(proBody, JSON.parse(proBody), env)
  assert.ok(proEvent)
  await applyNormalizedBillingEvent(proEvent, store, t0)

  const proQuotas = await resolveEffectiveUserQuotas("user_life", store, t0)
  assert.equal(proQuotas.planId, "pro_studio")
  assert.equal(proQuotas.maxVideos, 200)
  assert.equal(proQuotas.maxConcurrentChannels, 3)
  assert.equal(proQuotas.maxResolution, "1080p")

  // Transition to past_due -> grace window preserves Pro Studio temporarily, then reverts to Free
  const pastDueBody = JSON.stringify({
    id: "evt_s3",
    type: "invoice.payment_failed",
    data: {
      object: {
        id: "in_1",
        subscription: "sub_s1",
        customer: "cus_s1",
      },
    },
  })
  const pastDueEvent = normalizeStripeWebhookEvent(pastDueBody, JSON.parse(pastDueBody), env)
  assert.ok(pastDueEvent)
  await applyNormalizedBillingEvent(pastDueEvent, store, t0)

  const duringGrace = await resolveEffectiveUserQuotas(
    "user_life",
    store,
    new Date("2026-07-02T00:00:00.000Z"),
  )
  assert.equal(duringGrace.planId, "pro_studio")
  assert.equal(duringGrace.isGracePeriod, true)
  assert.equal(duringGrace.subscriptionStatus, "past_due")

  const afterGrace = await resolveEffectiveUserQuotas(
    "user_life",
    store,
    new Date("2026-07-10T00:00:00.000Z"),
  )
  assert.equal(afterGrace.planId, "free")
  assert.equal(afterGrace.preservesExistingData, true)

  // Cancel immediately reverts to Free and keeps data safe
  const canceledBody = JSON.stringify({
    id: "evt_s4",
    type: "customer.subscription.deleted",
    data: {
      object: {
        id: "sub_s1",
        customer: "cus_s1",
        status: "canceled",
      },
    },
  })
  const canceledEvent = normalizeStripeWebhookEvent(canceledBody, JSON.parse(canceledBody), env)
  assert.ok(canceledEvent)
  const cancelRes = await applyNormalizedBillingEvent(canceledEvent, store, t0)
  assert.equal(cancelRes.nextPlanId, "free")
  assert.equal(cancelRes.status, "canceled")

  // Re-activate via Razorpay then cancel at period end via helper
  const rzpActiveRaw = JSON.stringify({
    event: "subscription.activated",
    event_id: "evt_rzp_reactivate",
    payload: {
      subscription: {
        entity: {
          id: "sub_rzp_99",
          customer_id: "cust_rzp_99",
          status: "active",
          current_start: Math.floor(t0.getTime() / 1000),
          current_end: Math.floor(new Date("2026-08-01T00:00:00.000Z").getTime() / 1000),
          notes: { userId: "user_life", planId: "creator" },
        },
      },
    },
  })
  const rzpActiveEvent = normalizeRazorpayWebhookEvent(
    rzpActiveRaw,
    JSON.parse(rzpActiveRaw),
    {},
  )
  assert.ok(rzpActiveEvent)
  await applyNormalizedBillingEvent(rzpActiveEvent, store, t0)

  const cancelAtEnd = await cancelUserSubscription(
    { userId: "user_life", immediate: false },
    store,
    {},
    t0,
  )
  assert.equal(cancelAtEnd.ok, true)
  assert.equal(cancelAtEnd.subscription?.cancelAtPeriodEnd, true)
})

test("Razorpay checkout prefills available account contact details without dummy fallbacks (#89)", async () => {
  // Mock/test mode without saved contact details -> empty prefill, never dummy values
  const noContact = await createCheckoutSession(
    {
      userId: "u_no_contact",
      provider: "razorpay",
      planId: "creator",
      successUrl: "https://permarelay.co.in/billing",
      cancelUrl: "https://permarelay.co.in/billing?checkout=canceled",
    },
    {},
  )
  assert.deepEqual(noContact.razorpayCheckout?.prefill, {})

  // Mock/test mode with account name + email (no phone) -> prefills name & email only
  const withEmail = await createCheckoutSession(
    {
      userId: "u_email",
      userName: "Raj Creator",
      userEmail: "raj@permarelay.co.in",
      provider: "razorpay",
      planId: "creator",
      successUrl: "https://permarelay.co.in/billing",
      cancelUrl: "https://permarelay.co.in/billing?checkout=canceled",
    },
    {},
  )
  assert.deepEqual(withEmail.razorpayCheckout?.prefill, {
    name: "Raj Creator",
    email: "raj@permarelay.co.in",
  })

  // Live API payload includes notify_info only for supplied real fields and returns razorpayCheckout
  let capturedBody = null
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}"))
    return new Response(
      JSON.stringify({ id: "sub_rzp_live_1", short_url: "https://rzp.io/i/test123" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )
  }
  try {
    const liveRes = await createCheckoutSession(
      {
        userId: "u_live",
        userName: "Raj Creator",
        userEmail: "raj@permarelay.co.in",
        userPhone: "+919876543210",
        provider: "razorpay",
        planId: "pro_studio",
        successUrl: "https://permarelay.co.in/billing",
        cancelUrl: "https://permarelay.co.in/billing?checkout=canceled",
      },
      {
        RAZORPAY_KEY_ID: "rzp_test_123456",
        RAZORPAY_KEY_SECRET: "secret_test_123456",
        RAZORPAY_PLAN_PRO_STUDIO_MONTHLY: "plan_pro_123",
      },
    )
    assert.deepEqual(capturedBody?.notify_info, {
      notify_email: "raj@permarelay.co.in",
      notify_phone: "+919876543210",
    })
    assert.equal(liveRes.razorpayCheckout?.keyId, "rzp_test_123456")
    assert.equal(liveRes.razorpayCheckout?.subscriptionId, "sub_rzp_live_1")
    assert.deepEqual(liveRes.razorpayCheckout?.prefill, {
      name: "Raj Creator",
      email: "raj@permarelay.co.in",
      contact: "+919876543210",
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})
