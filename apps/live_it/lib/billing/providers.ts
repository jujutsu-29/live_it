import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { isValidPlanId, type PlanId } from "../growth/plans"
import {
  PLAN_PRICING,
  type BillingCurrency,
  type BillingMode,
  type BillingProvider,
  type CheckoutSessionInput,
  type CheckoutSessionResult,
  type NormalizedBillingEvent,
  type PortalSessionInput,
  type PortalSessionResult,
  type SubscriptionStatus,
} from "./types"

export const DEFAULT_STRIPE_TOLERANCE_SECONDS = 300

export type BillingEnv = Record<string, string | undefined>

export interface WebhookSignatureResult {
  ok: boolean
  timestamp?: number
  error?: string
}

function hashPayload(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex")
}

function safeCompareHex(aHex: string, bHex: string): boolean {
  if (!/^[0-9a-fA-F]+$/.test(aHex) || !/^[0-9a-fA-F]+$/.test(bHex)) {
    return false
  }
  if (aHex.length !== bHex.length) {
    return false
  }
  const aBuf = Buffer.from(aHex, "hex")
  const bBuf = Buffer.from(bHex, "hex")
  return aBuf.length === bBuf.length && timingSafeEqual(aBuf, bBuf)
}

export function getCurrencyForProvider(provider: BillingProvider): BillingCurrency {
  return provider === "razorpay" ? "INR" : "USD"
}

export function detectBillingMode(
  provider: BillingProvider,
  env: BillingEnv = process.env,
): BillingMode {
  const explicit = env.BILLING_MODE?.trim().toLowerCase()
  if (explicit === "test") return "test"
  if (explicit === "live") return "live"

  if (provider === "razorpay") {
    const keyId = env.RAZORPAY_KEY_ID?.trim() ?? ""
    if (keyId.startsWith("rzp_live_")) return "live"
    return "test"
  }

  const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? ""
  if (secretKey.startsWith("sk_live_")) return "live"
  return "test"
}

export function detectGlobalBillingMode(env: BillingEnv = process.env): BillingMode {
  const explicit = env.BILLING_MODE?.trim().toLowerCase()
  if (explicit === "test") return "test"
  if (explicit === "live") return "live"

  if (
    detectBillingMode("razorpay", env) === "live" ||
    detectBillingMode("stripe", env) === "live"
  ) {
    return "live"
  }
  return "test"
}

export function getDefaultBillingProvider(env: BillingEnv = process.env): BillingProvider {
  const configured = env.BILLING_DEFAULT_PROVIDER?.trim().toLowerCase()
  if (configured === "stripe" || configured === "razorpay") {
    return configured
  }
  return "razorpay"
}

export function isProviderConfigured(
  provider: BillingProvider,
  env: BillingEnv = process.env,
): boolean {
  if (provider === "razorpay") {
    return Boolean(env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim())
  }
  return Boolean(env.STRIPE_SECRET_KEY?.trim())
}

export function getExecutionMode(
  provider: BillingProvider,
  env: BillingEnv = process.env,
): "live_api" | "mock" {
  return isProviderConfigured(provider, env) ? "live_api" : "mock"
}

export function getWebhookSecret(
  provider: BillingProvider,
  env: BillingEnv = process.env,
): string | undefined {
  if (provider === "razorpay") {
    return env.RAZORPAY_WEBHOOK_SECRET?.trim() || undefined
  }
  return env.STRIPE_WEBHOOK_SECRET?.trim() || undefined
}

export function mapPlanIdToProviderPlanId(
  provider: BillingProvider,
  planId: Exclude<PlanId, "free">,
  env: BillingEnv = process.env,
): string | null {
  if (provider === "razorpay") {
    if (planId === "creator") return env.RAZORPAY_PLAN_CREATOR_MONTHLY?.trim() || null
    return env.RAZORPAY_PLAN_PRO_STUDIO_MONTHLY?.trim() || null
  }
  if (planId === "creator") return env.STRIPE_PRICE_CREATOR_MONTHLY?.trim() || null
  return env.STRIPE_PRICE_PRO_STUDIO_MONTHLY?.trim() || null
}

export function mapProviderPlanIdToPlanId(
  provider: BillingProvider,
  providerPlanId: string | null | undefined,
  env: BillingEnv = process.env,
): PlanId | null {
  if (!providerPlanId) return null
  if (provider === "razorpay") {
    if (providerPlanId === env.RAZORPAY_PLAN_CREATOR_MONTHLY?.trim()) return "creator"
    if (providerPlanId === env.RAZORPAY_PLAN_PRO_STUDIO_MONTHLY?.trim()) return "pro_studio"
    return null
  }
  if (providerPlanId === env.STRIPE_PRICE_CREATOR_MONTHLY?.trim()) return "creator"
  if (providerPlanId === env.STRIPE_PRICE_PRO_STUDIO_MONTHLY?.trim()) return "pro_studio"
  return null
}

// ---------------------------------------------------------------------------
// Razorpay webhook verification & normalization
// ---------------------------------------------------------------------------

export function computeRazorpayWebhookSignature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex")
}

export function verifyRazorpayWebhookSignature(input: {
  payload: string
  signatureHeader: string | null | undefined
  secret: string | undefined
}): WebhookSignatureResult {
  const { payload, signatureHeader, secret } = input
  if (!secret || !secret.trim()) {
    return { ok: false, error: "Razorpay webhook secret is not configured." }
  }
  const candidate = signatureHeader?.trim()
  if (!candidate) {
    return { ok: false, error: "Missing X-Razorpay-Signature header." }
  }
  const expected = computeRazorpayWebhookSignature(payload, secret)
  if (!safeCompareHex(candidate, expected)) {
    return { ok: false, error: "Invalid Razorpay webhook signature." }
  }
  return { ok: true }
}

function unixToDate(value: unknown): Date | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return new Date(value * 1000)
  }
  return null
}

function mapRazorpayStatus(rawEventType: string, rawStatus: unknown): SubscriptionStatus | null {
  if (rawEventType === "subscription.cancelled" || rawEventType === "subscription.completed") {
    return "canceled"
  }
  if (rawEventType === "subscription.pending" || rawEventType === "subscription.halted") {
    return "past_due"
  }
  if (rawEventType === "subscription.activated" || rawEventType === "subscription.charged") {
    return "active"
  }
  if (typeof rawStatus === "string") {
    switch (rawStatus.toLowerCase()) {
      case "active":
      case "authenticated":
        return "active"
      case "trialing":
        return "trialing"
      case "pending":
      case "halted":
        return "past_due"
      case "cancelled":
      case "completed":
      case "expired":
        return "canceled"
    }
  }
  return null
}

export function normalizeRazorpayWebhookEvent(
  rawBody: string,
  payload: Record<string, unknown>,
  env: BillingEnv = process.env,
  headerEventId?: string | null,
): NormalizedBillingEvent | null {
  const eventType = typeof payload.event === "string" ? payload.event : ""
  if (!eventType.startsWith("subscription.")) {
    return null
  }

  const eventPayload = payload.payload as
    | { subscription?: { entity?: Record<string, unknown> } }
    | undefined
  const entity = eventPayload?.subscription?.entity
  if (!entity || typeof entity !== "object") {
    return null
  }

  const notes = (entity.notes ?? {}) as Record<string, unknown>
  const userId = typeof notes.userId === "string" && notes.userId.trim() ? notes.userId.trim() : null
  const planFromNotes = typeof notes.planId === "string" && isValidPlanId(notes.planId)
    ? notes.planId
    : null
  const planFromId = mapProviderPlanIdToPlanId(
    "razorpay",
    typeof entity.plan_id === "string" ? entity.plan_id : null,
    env,
  )
  const status = mapRazorpayStatus(eventType, entity.status)
  const eventId =
    headerEventId?.trim() ||
    (typeof payload.event_id === "string" && payload.event_id.trim()) ||
    `${eventType}:${String(entity.id ?? "unknown")}:${String(entity.current_start ?? entity.created_at ?? hashPayload(rawBody).slice(0, 12))}`

  const isCanceled = status === "canceled"

  return {
    provider: "razorpay",
    eventId,
    eventType,
    userId,
    planId: planFromNotes ?? planFromId ?? null,
    status,
    providerCustomerId: typeof entity.customer_id === "string" ? entity.customer_id : null,
    providerSubscriptionId: typeof entity.id === "string" ? entity.id : null,
    currency: "INR",
    mode: detectBillingMode("razorpay", env),
    currentPeriodStart: unixToDate(entity.current_start),
    currentPeriodEnd: unixToDate(entity.current_end),
    cancelAtPeriodEnd: isCanceled ? false : null,
    canceledAt: isCanceled ? new Date() : null,
    rawHash: hashPayload(rawBody),
  }
}

// ---------------------------------------------------------------------------
// Stripe webhook verification & normalization
// ---------------------------------------------------------------------------

export function parseStripeSignatureHeader(header: string | null | undefined): {
  timestamp: number | null
  signatures: string[]
} {
  if (!header) {
    return { timestamp: null, signatures: [] }
  }

  let timestamp: number | null = null
  const signatures: string[] = []

  for (const part of header.split(",")) {
    const [rawKey, rawValue] = part.trim().split("=", 2)
    if (!rawKey || !rawValue) continue
    if (rawKey === "t") {
      const parsed = Number.parseInt(rawValue, 10)
      if (Number.isFinite(parsed) && parsed > 0) {
        timestamp = parsed
      }
    } else if (rawKey === "v1") {
      signatures.push(rawValue.trim())
    }
  }

  return { timestamp, signatures }
}

export function computeStripeWebhookSignature(
  payload: string,
  timestamp: number,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest("hex")
}

export function verifyStripeWebhookSignature(input: {
  payload: string
  signatureHeader: string | null | undefined
  secret: string | undefined
  nowSeconds?: number
  toleranceSeconds?: number
}): WebhookSignatureResult {
  const { payload, signatureHeader, secret } = input
  if (!secret || !secret.trim()) {
    return { ok: false, error: "Stripe webhook signing secret is not configured." }
  }

  const { timestamp, signatures } = parseStripeSignatureHeader(signatureHeader)
  if (!timestamp || signatures.length === 0) {
    return { ok: false, error: "Missing or malformed Stripe-Signature header." }
  }

  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000)
  const toleranceSeconds = input.toleranceSeconds ?? DEFAULT_STRIPE_TOLERANCE_SECONDS
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { ok: false, error: "Webhook signature timestamp is outside the allowed replay window." }
  }

  const expectedHex = computeStripeWebhookSignature(payload, timestamp, secret)
  for (const candidateHex of signatures) {
    if (safeCompareHex(candidateHex, expectedHex)) {
      return { ok: true, timestamp }
    }
  }

  return { ok: false, error: "Invalid Stripe webhook signature." }
}

function mapStripeStatus(eventType: string, rawStatus: unknown): SubscriptionStatus | null {
  if (eventType === "customer.subscription.deleted") return "canceled"
  if (eventType === "invoice.payment_failed") return "past_due"
  if (eventType === "checkout.session.completed" || eventType === "invoice.payment_succeeded") {
    return "active"
  }
  if (typeof rawStatus === "string") {
    switch (rawStatus.toLowerCase()) {
      case "active":
        return "active"
      case "trialing":
        return "trialing"
      case "past_due":
      case "unpaid":
      case "incomplete":
        return "past_due"
      case "canceled":
      case "incomplete_expired":
        return "canceled"
    }
  }
  return null
}

const STRIPE_SUPPORTED_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "invoice.payment_succeeded",
])

export function normalizeStripeWebhookEvent(
  rawBody: string,
  payload: Record<string, unknown>,
  env: BillingEnv = process.env,
): NormalizedBillingEvent | null {
  const eventType = typeof payload.type === "string" ? payload.type : ""
  if (!STRIPE_SUPPORTED_EVENTS.has(eventType)) {
    return null
  }
  const eventId = typeof payload.id === "string" ? payload.id.trim() : ""
  if (!eventId) {
    return null
  }

  const data = payload.data as { object?: Record<string, unknown> } | undefined
  const obj = data?.object
  if (!obj || typeof obj !== "object") {
    return null
  }

  const metadata = (obj.metadata ?? {}) as Record<string, unknown>
  const userId =
    (typeof metadata.userId === "string" && metadata.userId.trim()) ||
    (typeof obj.client_reference_id === "string" && obj.client_reference_id.trim()) ||
    null

  const itemsData = (obj.items as { data?: Array<{ price?: { id?: string } }> } | undefined)?.data
  const priceId = itemsData?.[0]?.price?.id ?? null
  const planFromMetadata =
    typeof metadata.planId === "string" && isValidPlanId(metadata.planId)
      ? metadata.planId
      : null
  const planFromPrice = mapProviderPlanIdToPlanId("stripe", priceId, env)
  const status = mapStripeStatus(eventType, obj.status)

  const providerSubscriptionId =
    eventType === "checkout.session.completed"
      ? typeof obj.subscription === "string"
        ? obj.subscription
        : typeof obj.id === "string"
          ? obj.id
          : null
      : eventType.startsWith("invoice.")
        ? typeof obj.subscription === "string"
          ? obj.subscription
          : null
        : typeof obj.id === "string"
          ? obj.id
          : null

  const cancelAtPeriodEnd =
    typeof obj.cancel_at_period_end === "boolean" ? obj.cancel_at_period_end : null
  const isCanceled = status === "canceled"

  return {
    provider: "stripe",
    eventId,
    eventType,
    userId,
    planId: planFromMetadata ?? planFromPrice ?? null,
    status,
    providerCustomerId: typeof obj.customer === "string" ? obj.customer : null,
    providerSubscriptionId,
    currency: "USD",
    mode: detectBillingMode("stripe", env),
    currentPeriodStart: unixToDate(obj.current_period_start),
    currentPeriodEnd: unixToDate(obj.current_period_end),
    cancelAtPeriodEnd,
    canceledAt: isCanceled ? new Date() : null,
    rawHash: hashPayload(rawBody),
  }
}

export function detectWebhookProvider(headers: Headers): BillingProvider | null {
  if (headers.get("x-razorpay-signature")) return "razorpay"
  if (headers.get("stripe-signature")) return "stripe"
  return null
}

// ---------------------------------------------------------------------------
// Checkout / Portal / Cancel operations (live REST API or deterministic mock)
// ---------------------------------------------------------------------------

function makeDeterministicId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`
}

function buildRazorpayPrefill(input: Pick<CheckoutSessionInput, "userName" | "userEmail" | "userPhone">): {
  name?: string
  email?: string
  contact?: string
} {
  const prefill: { name?: string; email?: string; contact?: string } = {}
  const name = input.userName?.trim()
  const email = input.userEmail?.trim()
  const contact = input.userPhone?.trim()
  if (name) prefill.name = name
  if (email) prefill.email = email
  if (contact) prefill.contact = contact
  return prefill
}

export async function createCheckoutSession(
  input: CheckoutSessionInput,
  env: BillingEnv = process.env,
): Promise<CheckoutSessionResult> {
  const mode = detectBillingMode(input.provider, env)
  const executionMode = getExecutionMode(input.provider, env)
  const currency = getCurrencyForProvider(input.provider)
  const pricing = PLAN_PRICING[input.planId]
  const amount = currency === "INR" ? pricing.inrMonthly : pricing.usdMonthly
  const prefill = buildRazorpayPrefill(input)

  if (executionMode === "mock") {
    const sessionId = makeDeterministicId(`cs_${input.provider}_test`)
    const separator = input.successUrl.includes("?") ? "&" : "?"
    return {
      provider: input.provider,
      mode: "test",
      executionMode: "mock",
      sessionId,
      url: `${input.successUrl}${separator}checkout=success&provider=${input.provider}&plan=${input.planId}&session_id=${sessionId}`,
      planId: input.planId,
      currency,
      amount,
      ...(input.provider === "razorpay"
        ? {
            razorpayCheckout: {
              keyId: "rzp_test_mock",
              subscriptionId: sessionId,
              prefill,
            },
          }
        : {}),
    }
  }

  const providerPlanId = mapPlanIdToProviderPlanId(input.provider, input.planId, env)
  if (!providerPlanId) {
    throw new Error(
      `Missing ${input.provider} plan configuration for ${input.planId}.`,
    )
  }

  if (input.provider === "razorpay") {
    const keyId = env.RAZORPAY_KEY_ID!.trim()
    const keySecret = env.RAZORPAY_KEY_SECRET!.trim()
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64")
    const notifyInfo: { notify_email?: string; notify_phone?: string } = {}
    if (prefill.email) notifyInfo.notify_email = prefill.email
    if (prefill.contact) notifyInfo.notify_phone = prefill.contact

    const response = await fetch("https://api.razorpay.com/v1/subscriptions", {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        plan_id: providerPlanId,
        total_count: 120,
        customer_notify: 1,
        ...(Object.keys(notifyInfo).length > 0 ? { notify_info: notifyInfo } : {}),
        notes: {
          userId: input.userId,
          planId: input.planId,
        },
      }),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => "")
      throw new Error(`Razorpay checkout creation failed (${response.status}): ${detail.slice(0, 200)}`)
    }
    const data = (await response.json()) as { id: string; short_url?: string }
    return {
      provider: "razorpay",
      mode,
      executionMode: "live_api",
      sessionId: data.id,
      url: data.short_url ?? input.successUrl,
      planId: input.planId,
      currency: "INR",
      amount,
      razorpayCheckout: {
        keyId,
        subscriptionId: data.id,
        prefill,
      },
    }
  }

  // Stripe REST API Checkout Session
  const params = new URLSearchParams({
    mode: "subscription",
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    "line_items[0][price]": providerPlanId,
    "line_items[0][quantity]": "1",
    client_reference_id: input.userId,
    "metadata[userId]": input.userId,
    "metadata[planId]": input.planId,
    "subscription_data[metadata][userId]": input.userId,
    "subscription_data[metadata][planId]": input.planId,
  })
  if (input.userEmail) {
    params.set("customer_email", input.userEmail)
  }

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY!.trim()}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => "")
    throw new Error(`Stripe checkout creation failed (${response.status}): ${detail.slice(0, 200)}`)
  }
  const data = (await response.json()) as { id: string; url?: string }
  return {
    provider: "stripe",
    mode,
    executionMode: "live_api",
    sessionId: data.id,
    url: data.url ?? input.successUrl,
    planId: input.planId,
    currency: "USD",
    amount,
  }
}

export async function createPortalSession(
  input: PortalSessionInput,
  env: BillingEnv = process.env,
): Promise<PortalSessionResult> {
  const mode = detectBillingMode(input.provider, env)
  const executionMode = getExecutionMode(input.provider, env)

  if (executionMode === "mock") {
    const sessionId = makeDeterministicId(`bps_${input.provider}_test`)
    const separator = input.returnUrl.includes("?") ? "&" : "?"
    return {
      provider: input.provider,
      mode: "test",
      executionMode: "mock",
      sessionId,
      url: `${input.returnUrl}${separator}portal_session=${sessionId}&provider=${input.provider}`,
    }
  }

  if (input.provider === "stripe" && input.providerCustomerId) {
    const params = new URLSearchParams({
      customer: input.providerCustomerId,
      return_url: input.returnUrl,
    })
    const response = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY!.trim()}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => "")
      throw new Error(`Stripe portal creation failed (${response.status}): ${detail.slice(0, 200)}`)
    }
    const data = (await response.json()) as { id: string; url: string }
    return {
      provider: "stripe",
      mode,
      executionMode: "live_api",
      sessionId: data.id,
      url: data.url,
    }
  }

  // Razorpay does not host a standalone billing portal; return the app billing page URL.
  return {
    provider: input.provider,
    mode,
    executionMode: "live_api",
    sessionId: input.providerSubscriptionId ?? makeDeterministicId("rzp_portal"),
    url: input.returnUrl,
  }
}

export async function cancelProviderSubscription(
  input: {
    provider: BillingProvider
    providerSubscriptionId: string | null
    immediate?: boolean
  },
  env: BillingEnv = process.env,
): Promise<{ ok: boolean; executionMode: "live_api" | "mock" }> {
  const executionMode = getExecutionMode(input.provider, env)
  if (executionMode === "mock" || !input.providerSubscriptionId) {
    return { ok: true, executionMode: "mock" }
  }

  if (input.provider === "razorpay") {
    const keyId = env.RAZORPAY_KEY_ID!.trim()
    const keySecret = env.RAZORPAY_KEY_SECRET!.trim()
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64")
    const response = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(input.providerSubscriptionId)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${authHeader}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          cancel_at_cycle_end: input.immediate ? 0 : 1,
        }),
      },
    )
    return { ok: response.ok, executionMode: "live_api" }
  }

  const response = await fetch(
    `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(input.providerSubscriptionId)}`,
    {
      method: input.immediate ? "DELETE" : "POST",
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY!.trim()}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      ...(input.immediate
        ? {}
        : { body: new URLSearchParams({ cancel_at_period_end: "true" }).toString() }),
    },
  )
  return { ok: response.ok, executionMode: "live_api" }
}
