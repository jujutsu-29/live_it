import { createHmac, timingSafeEqual } from "node:crypto"
import { isValidPlanId, normalizePlanId, type PlanId } from "./plans"

export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300

export interface StripeWebhookSignatureResult {
  ok: boolean
  timestamp?: number
  error?: string
}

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
}): StripeWebhookSignatureResult {
  const { payload, signatureHeader, secret } = input
  if (!secret || !secret.trim()) {
    return { ok: false, error: "Webhook signing secret is not configured." }
  }

  const { timestamp, signatures } = parseStripeSignatureHeader(signatureHeader)
  if (!timestamp || signatures.length === 0) {
    return { ok: false, error: "Missing or malformed webhook signature header." }
  }

  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000)
  const toleranceSeconds = input.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { ok: false, error: "Webhook signature timestamp is outside the allowed tolerance." }
  }

  const expectedHex = computeStripeWebhookSignature(payload, timestamp, secret)
  const expectedBuf = Buffer.from(expectedHex, "hex")

  for (const candidateHex of signatures) {
    if (!/^[0-9a-fA-F]+$/.test(candidateHex) || candidateHex.length !== expectedHex.length) {
      continue
    }
    const candidateBuf = Buffer.from(candidateHex, "hex")
    if (candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)) {
      return { ok: true, timestamp }
    }
  }

  return { ok: false, error: "Invalid webhook signature." }
}

export function getPlanStripePriceId(
  planId: PlanId,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (planId === "creator") return env.STRIPE_PRICE_CREATOR_MONTHLY ?? null
  if (planId === "pro_studio") return env.STRIPE_PRICE_PRO_STUDIO_MONTHLY ?? null
  return null
}

export function mapPriceIdToPlanId(
  priceId: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): PlanId {
  if (!priceId) return "free"
  if (env.STRIPE_PRICE_PRO_STUDIO_MONTHLY && priceId === env.STRIPE_PRICE_PRO_STUDIO_MONTHLY) {
    return "pro_studio"
  }
  if (env.STRIPE_PRICE_CREATOR_MONTHLY && priceId === env.STRIPE_PRICE_CREATOR_MONTHLY) {
    return "creator"
  }
  if (priceId === "price_pro_studio_monthly") return "pro_studio"
  if (priceId === "price_creator_monthly") return "creator"
  return "free"
}

export interface CheckoutSessionInput {
  userId: string
  planId: Exclude<PlanId, "free">
  successUrl: string
  cancelUrl: string
  customerEmail?: string
  env?: Record<string, string | undefined>
}

export interface BillingSessionResult {
  mode: "mock" | "live"
  sessionId: string
  url: string
  planId?: PlanId
  expiresAt: string
}

export function createCheckoutSessionContract(input: CheckoutSessionInput): BillingSessionResult {
  const env = input.env ?? process.env
  const hasLiveKey = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_SECRET_KEY.trim())
  const sessionId = `cs_${hasLiveKey ? "live" : "test"}_${input.planId}_${input.userId.slice(0, 12)}`
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString()

  if (!hasLiveKey) {
    const separator = input.successUrl.includes("?") ? "&" : "?"
    return {
      mode: "mock",
      sessionId,
      url: `${input.successUrl}${separator}checkout_session=${encodeURIComponent(sessionId)}&plan=${encodeURIComponent(input.planId)}`,
      planId: input.planId,
      expiresAt,
    }
  }

  return {
    mode: "live",
    sessionId,
    url: `https://checkout.stripe.com/c/pay/${encodeURIComponent(sessionId)}`,
    planId: input.planId,
    expiresAt,
  }
}

export function createBillingPortalSessionContract(input: {
  userId: string
  customerId?: string | null
  returnUrl: string
  env?: Record<string, string | undefined>
}): BillingSessionResult {
  const env = input.env ?? process.env
  const hasLiveKey = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_SECRET_KEY.trim())
  const sessionId = `bps_${hasLiveKey ? "live" : "test"}_${input.userId.slice(0, 12)}`
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString()

  if (!hasLiveKey) {
    const separator = input.returnUrl.includes("?") ? "&" : "?"
    return {
      mode: "mock",
      sessionId,
      url: `${input.returnUrl}${separator}portal_session=${encodeURIComponent(sessionId)}`,
      expiresAt,
    }
  }

  return {
    mode: "live",
    sessionId,
    url: `https://billing.stripe.com/p/session/${encodeURIComponent(sessionId)}`,
    expiresAt,
  }
}

export type SupportedBillingEventType =
  | "checkout.session.completed"
  | "customer.subscription.created"
  | "customer.subscription.updated"
  | "customer.subscription.deleted"

export interface BillingWebhookEvent {
  id: string
  type: SupportedBillingEventType | string
  data: {
    object: {
      id?: string
      customer?: string
      status?: string
      metadata?: {
        userId?: string
        planId?: string
      }
      items?: {
        data?: Array<{
          price?: { id?: string }
        }>
      }
    }
  }
}

export interface UserSubscriptionState {
  userId: string
  planId: PlanId
  subscriptionStatus: string
  stripeCustomerId?: string | null
  stripeSubscriptionId?: string | null
  updatedAt: string
}

export interface BillingSyncStore {
  hasProcessedEvent(eventId: string): Promise<boolean> | boolean
  markEventProcessed(eventId: string): Promise<void> | void
  getUserSubscription(userId: string): Promise<UserSubscriptionState | null> | UserSubscriptionState | null
  upsertUserSubscription(state: UserSubscriptionState): Promise<void> | void
}

export interface BillingSyncResult {
  handled: boolean
  duplicate: boolean
  reason?: string
  userId?: string
  previousPlanId?: PlanId
  nextPlanId?: PlanId
}

export async function syncSubscriptionPlanEvent(
  event: BillingWebhookEvent,
  store: BillingSyncStore,
  env: Record<string, string | undefined> = process.env,
): Promise<BillingSyncResult> {
  if (!event?.id || !event?.type) {
    return { handled: false, duplicate: false, reason: "invalid_event" }
  }

  if (await store.hasProcessedEvent(event.id)) {
    return { handled: false, duplicate: true, reason: "already_processed" }
  }

  const supported: ReadonlySet<string> = new Set([
    "checkout.session.completed",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
  ])

  if (!supported.has(event.type)) {
    await store.markEventProcessed(event.id)
    return { handled: false, duplicate: false, reason: "ignored_event_type" }
  }

  const obj = event.data?.object ?? {}
  const userId = obj.metadata?.userId?.trim()
  if (!userId) {
    await store.markEventProcessed(event.id)
    return { handled: false, duplicate: false, reason: "missing_user_id" }
  }

  const existing = await store.getUserSubscription(userId)
  const previousPlanId: PlanId = existing ? normalizePlanId(existing.planId) : "free"

  let nextPlanId: PlanId = previousPlanId
  let subscriptionStatus = obj.status ?? "active"

  if (event.type === "customer.subscription.deleted" || obj.status === "canceled" || obj.status === "unpaid") {
    nextPlanId = "free"
    subscriptionStatus = obj.status ?? "canceled"
  } else {
    const metadataPlan = obj.metadata?.planId
    const priceId = obj.items?.data?.[0]?.price?.id
    if (isValidPlanId(metadataPlan)) {
      nextPlanId = metadataPlan
    } else if (priceId) {
      nextPlanId = mapPriceIdToPlanId(priceId, env)
    } else {
      nextPlanId = "free"
    }
  }

  await store.upsertUserSubscription({
    userId,
    planId: nextPlanId,
    subscriptionStatus,
    stripeCustomerId: obj.customer ?? existing?.stripeCustomerId ?? null,
    stripeSubscriptionId: obj.id ?? existing?.stripeSubscriptionId ?? null,
    updatedAt: new Date().toISOString(),
  })

  await store.markEventProcessed(event.id)

  return {
    handled: true,
    duplicate: false,
    userId,
    previousPlanId,
    nextPlanId,
  }
}

export function createInMemoryBillingSyncStore(): BillingSyncStore & {
  processedEvents: Set<string>
  subscriptions: Map<string, UserSubscriptionState>
} {
  const processedEvents = new Set<string>()
  const subscriptions = new Map<string, UserSubscriptionState>()

  return {
    processedEvents,
    subscriptions,
    hasProcessedEvent: (eventId) => processedEvents.has(eventId),
    markEventProcessed: (eventId) => {
      processedEvents.add(eventId)
    },
    getUserSubscription: (userId) => subscriptions.get(userId) ?? null,
    upsertUserSubscription: (state) => {
      subscriptions.set(state.userId, state)
    },
  }
}
