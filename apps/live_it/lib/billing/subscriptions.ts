import { getPlanEntitlements, listPlans, type PlanId } from "../growth/plans"
import {
  cancelProviderSubscription,
  detectBillingMode,
  detectGlobalBillingMode,
  getDefaultBillingProvider,
  isProviderConfigured,
  type BillingEnv,
} from "./providers"
import {
  PLAN_PRICING,
  type BillingPrismaClient,
  type BillingProvider,
  type BillingSummaryResponse,
  type BillingWebhookEventDelegate,
  type BillingWebhookEventRecord,
  type EffectiveUserQuotas,
  type NormalizedBillingEvent,
  type SubscriptionDelegate,
  type SubscriptionRecord,
} from "./types"

const DEFAULT_GRACE_PERIOD_MS = 3 * 24 * 60 * 60 * 1000 // 3 days

export function getSubscriptionDelegate(client: unknown): SubscriptionDelegate | null {
  const delegate = (client as BillingPrismaClient | null | undefined)?.subscription
  if (!delegate || typeof delegate.findUnique !== "function") {
    return null
  }
  return delegate
}

export function getBillingWebhookEventDelegate(
  client: unknown,
): BillingWebhookEventDelegate | null {
  const delegate = (client as BillingPrismaClient | null | undefined)?.billingWebhookEvent
  if (!delegate || typeof delegate.findUnique !== "function") {
    return null
  }
  return delegate
}

export interface BillingStore {
  readonly storageReady: boolean
  findSubscriptionByUserId(userId: string): Promise<SubscriptionRecord | null>
  findSubscriptionByProviderId(providerSubscriptionId: string): Promise<SubscriptionRecord | null>
  upsertSubscription(
    userId: string,
    data: Omit<SubscriptionRecord, "id" | "userId" | "createdAt" | "updatedAt">,
  ): Promise<SubscriptionRecord>
  updateSubscription(
    userId: string,
    data: Partial<Omit<SubscriptionRecord, "id" | "userId" | "createdAt" | "updatedAt">>,
  ): Promise<SubscriptionRecord>
  hasProcessedWebhookEvent(provider: BillingProvider, eventId: string): Promise<boolean>
  recordWebhookEvent(
    event: Omit<BillingWebhookEventRecord, "id" | "processedAt">,
  ): Promise<BillingWebhookEventRecord>
}

export function createPrismaBillingStore(client: unknown): BillingStore {
  const subscriptions = getSubscriptionDelegate(client)
  const webhookEvents = getBillingWebhookEventDelegate(client)
  const storageReady = Boolean(subscriptions && webhookEvents)

  return {
    storageReady,
    async findSubscriptionByUserId(userId) {
      if (!subscriptions) return null
      return subscriptions.findUnique({ where: { userId } })
    },
    async findSubscriptionByProviderId(providerSubscriptionId) {
      if (!subscriptions) return null
      return subscriptions.findUnique({ where: { providerSubscriptionId } })
    },
    async upsertSubscription(userId, data) {
      if (!subscriptions) {
        throw new Error("Subscription storage is not yet initialized in this environment.")
      }
      return subscriptions.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      })
    },
    async updateSubscription(userId, data) {
      if (!subscriptions) {
        throw new Error("Subscription storage is not yet initialized in this environment.")
      }
      return subscriptions.update({
        where: { userId },
        data,
      })
    },
    async hasProcessedWebhookEvent(provider, eventId) {
      if (!webhookEvents) return false
      const existing = await webhookEvents.findUnique({
        where: { provider_eventId: { provider, eventId } },
      })
      return Boolean(existing)
    },
    async recordWebhookEvent(event) {
      if (!webhookEvents) {
        throw new Error("Webhook event storage is not yet initialized in this environment.")
      }
      return webhookEvents.create({ data: event })
    },
  }
}

export function createInMemoryBillingStore(): BillingStore & {
  subscriptions: Map<string, SubscriptionRecord>
  webhookEvents: Map<string, BillingWebhookEventRecord>
} {
  const subscriptions = new Map<string, SubscriptionRecord>()
  const webhookEvents = new Map<string, BillingWebhookEventRecord>()

  return {
    storageReady: true,
    subscriptions,
    webhookEvents,
    async findSubscriptionByUserId(userId) {
      return subscriptions.get(userId) ?? null
    },
    async findSubscriptionByProviderId(providerSubscriptionId) {
      for (const record of subscriptions.values()) {
        if (record.providerSubscriptionId === providerSubscriptionId) {
          return record
        }
      }
      return null
    },
    async upsertSubscription(userId, data) {
      const now = new Date()
      const existing = subscriptions.get(userId)
      const record: SubscriptionRecord = {
        id: existing?.id ?? `sub_${userId}`,
        userId,
        ...data,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      subscriptions.set(userId, record)
      return record
    },
    async updateSubscription(userId, data) {
      const existing = subscriptions.get(userId)
      if (!existing) {
        throw new Error(`No subscription found for user ${userId}`)
      }
      const updated: SubscriptionRecord = {
        ...existing,
        ...data,
        updatedAt: new Date(),
      }
      subscriptions.set(userId, updated)
      return updated
    },
    async hasProcessedWebhookEvent(provider, eventId) {
      return webhookEvents.has(`${provider}:${eventId}`)
    },
    async recordWebhookEvent(event) {
      const key = `${event.provider}:${event.eventId}`
      const record: BillingWebhookEventRecord = {
        id: `evt_${webhookEvents.size + 1}`,
        ...event,
        processedAt: new Date(),
      }
      webhookEvents.set(key, record)
      return record
    },
  }
}

export function resolveEffectivePlan(
  subscription: SubscriptionRecord | null | undefined,
  now: Date = new Date(),
): { planId: PlanId; isPaidActive: boolean; isGracePeriod: boolean } {
  if (!subscription) {
    return { planId: "free", isPaidActive: false, isGracePeriod: false }
  }

  if (subscription.status === "active" || subscription.status === "trialing") {
    const planId = subscription.planId
    return {
      planId,
      isPaidActive: planId !== "free",
      isGracePeriod: false,
    }
  }

  if (subscription.status === "past_due") {
    const graceDeadline = subscription.graceUntil ?? subscription.currentPeriodEnd
    if (graceDeadline && graceDeadline.getTime() > now.getTime() && subscription.planId !== "free") {
      return {
        planId: subscription.planId,
        isPaidActive: false,
        isGracePeriod: true,
      }
    }
    return { planId: "free", isPaidActive: false, isGracePeriod: false }
  }

  // Canceled: preserve paid tier through the end of the already-paid billing cycle
  if (
    subscription.status === "canceled" &&
    subscription.cancelAtPeriodEnd &&
    subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd.getTime() > now.getTime() &&
    subscription.planId !== "free"
  ) {
    return {
      planId: subscription.planId,
      isPaidActive: false,
      isGracePeriod: true,
    }
  }

  return { planId: "free", isPaidActive: false, isGracePeriod: false }
}

/**
 * Ties active subscription tier directly to #23 quota enforcement while
 * preserving all existing creator data on downgrade or cancellation.
 */
export async function resolveEffectiveUserQuotas(
  userId: string,
  store: BillingStore,
  now: Date = new Date(),
): Promise<EffectiveUserQuotas> {
  const subscription = store.storageReady
    ? await store.findSubscriptionByUserId(userId).catch(() => null)
    : null

  const { planId, isPaidActive, isGracePeriod } = resolveEffectivePlan(subscription, now)
  const entitlements = getPlanEntitlements(planId)

  return {
    userId,
    planId: entitlements.id,
    planName: entitlements.name,
    subscriptionStatus: subscription?.status ?? "free",
    isPaidActive,
    isGracePeriod,
    preservesExistingData: true,
    maxVideos: entitlements.maxVideos,
    maxUploadBytes: entitlements.maxUploadBytes,
    storageQuotaBytes: entitlements.storageQuotaBytes,
    maxConcurrentChannels: entitlements.maxConcurrentChannels,
    maxMultistreamDestinations: entitlements.maxMultistreamDestinations,
    monthlyAiCredits: entitlements.monthlyAiCredits,
    maxBitrateKbps: entitlements.maxBitrateKbps,
    maxResolution: entitlements.maxResolution,
    removableBranding: entitlements.removableBranding,
  }
}

export interface WebhookApplyResult {
  handled: boolean
  duplicate?: boolean
  reason?: string
  eventId: string
  provider: BillingProvider
  userId?: string
  previousPlanId?: PlanId
  nextPlanId?: PlanId
  status?: string
}

export async function applyNormalizedBillingEvent(
  event: NormalizedBillingEvent,
  store: BillingStore,
  now: Date = new Date(),
): Promise<WebhookApplyResult> {
  const alreadyProcessed = await store.hasProcessedWebhookEvent(
    event.provider,
    event.eventId,
  )
  if (alreadyProcessed) {
    return {
      handled: false,
      duplicate: true,
      eventId: event.eventId,
      provider: event.provider,
    }
  }

  let existing: SubscriptionRecord | null = null
  if (event.userId) {
    existing = await store.findSubscriptionByUserId(event.userId)
  }
  if (!existing && event.providerSubscriptionId) {
    existing = await store.findSubscriptionByProviderId(event.providerSubscriptionId)
  }

  const userId = event.userId ?? existing?.userId ?? null
  if (!userId) {
    await store.recordWebhookEvent({
      provider: event.provider,
      eventId: event.eventId,
      eventType: event.eventType,
      userId: null,
      payloadHash: event.rawHash,
    })
    return {
      handled: false,
      reason: "Unable to resolve userId for billing webhook event.",
      eventId: event.eventId,
      provider: event.provider,
    }
  }

  const previousPlanId: PlanId = existing
    ? resolveEffectivePlan(existing, now).planId
    : "free"

  const nextStatus = event.status ?? existing?.status ?? "active"
  const resolvedPlanId: PlanId =
    nextStatus === "canceled" && !event.cancelAtPeriodEnd
      ? "free"
      : event.planId ?? existing?.planId ?? "free"

  const graceUntil =
    nextStatus === "past_due"
      ? new Date(now.getTime() + DEFAULT_GRACE_PERIOD_MS)
      : nextStatus === "active" || nextStatus === "trialing"
        ? null
        : existing?.graceUntil ?? null

  const updated = await store.upsertSubscription(userId, {
    provider: event.provider,
    providerCustomerId: event.providerCustomerId ?? existing?.providerCustomerId ?? null,
    providerSubscriptionId:
      event.providerSubscriptionId ?? existing?.providerSubscriptionId ?? null,
    planId: resolvedPlanId,
    status: nextStatus,
    currency: event.currency,
    mode: event.mode,
    currentPeriodStart: event.currentPeriodStart ?? existing?.currentPeriodStart ?? now,
    currentPeriodEnd: event.currentPeriodEnd ?? existing?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd:
      event.cancelAtPeriodEnd ??
      (nextStatus === "canceled" ? false : existing?.cancelAtPeriodEnd ?? false),
    canceledAt:
      nextStatus === "canceled" ? event.canceledAt ?? now : null,
    graceUntil,
  })

  await store.recordWebhookEvent({
    provider: event.provider,
    eventId: event.eventId,
    eventType: event.eventType,
    userId,
    payloadHash: event.rawHash,
  })

  const nextPlanId = resolveEffectivePlan(updated, now).planId

  return {
    handled: true,
    eventId: event.eventId,
    provider: event.provider,
    userId,
    previousPlanId,
    nextPlanId,
    status: updated.status,
  }
}

export async function getSubscriptionSummaryForUser(
  userId: string,
  store: BillingStore,
  env: BillingEnv = process.env,
  now: Date = new Date(),
): Promise<BillingSummaryResponse> {
  const subscription = store.storageReady
    ? await store.findSubscriptionByUserId(userId).catch(() => null)
    : null
  const quotas = await resolveEffectiveUserQuotas(userId, store, now)
  const defaultProvider = getDefaultBillingProvider(env)

  return {
    storageReady: store.storageReady,
    mode: detectGlobalBillingMode(env),
    defaultProvider,
    providers: {
      razorpay: {
        configured: isProviderConfigured("razorpay", env),
        mode: detectBillingMode("razorpay", env),
        currency: "INR",
      },
      stripe: {
        configured: isProviderConfigured("stripe", env),
        mode: detectBillingMode("stripe", env),
        currency: "USD",
      },
    },
    subscription: {
      id: subscription?.id ?? null,
      provider: subscription?.provider ?? null,
      planId: quotas.planId,
      planName: quotas.planName,
      status: quotas.subscriptionStatus,
      currency: subscription?.currency ?? (defaultProvider === "razorpay" ? "INR" : "USD"),
      currentPeriodEnd: subscription?.currentPeriodEnd?.toISOString() ?? null,
      cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
      canceledAt: subscription?.canceledAt?.toISOString() ?? null,
      isGracePeriod: quotas.isGracePeriod,
    },
    quotas,
    plans: listPlans().map((plan) => {
      const pricing = PLAN_PRICING[plan.id]
      return {
        id: plan.id,
        name: plan.name,
        tagline: plan.tagline,
        inrMonthly: pricing.inrMonthly,
        usdMonthly: pricing.usdMonthly,
        inrDisplay: pricing.inrDisplay,
        usdDisplay: pricing.usdDisplay,
        maxVideos: plan.maxVideos,
        maxConcurrentChannels: plan.maxConcurrentChannels,
        maxMultistreamDestinations: plan.maxMultistreamDestinations,
        storageQuotaBytes: plan.storageQuotaBytes,
        maxResolution: plan.maxResolution,
        maxBitrateKbps: plan.maxBitrateKbps,
        monthlyAiCredits: plan.monthlyAiCredits,
        removableBranding: plan.removableBranding,
        highlights: plan.highlights,
      }
    }),
  }
}

export async function cancelUserSubscription(
  input: { userId: string; immediate?: boolean },
  store: BillingStore,
  env: BillingEnv = process.env,
  now: Date = new Date(),
): Promise<{
  ok: boolean
  subscription: SubscriptionRecord | null
  executionMode: "live_api" | "mock"
}> {
  if (!store.storageReady) {
    return { ok: false, subscription: null, executionMode: "mock" }
  }
  const existing = await store.findSubscriptionByUserId(input.userId)
  if (!existing) {
    return { ok: false, subscription: null, executionMode: "mock" }
  }

  const providerResult = await cancelProviderSubscription(
    {
      provider: existing.provider,
      providerSubscriptionId: existing.providerSubscriptionId,
      immediate: input.immediate,
    },
    env,
  )

  const updated = await store.updateSubscription(input.userId, {
    status: input.immediate ? "canceled" : existing.status,
    planId: input.immediate ? "free" : existing.planId,
    cancelAtPeriodEnd: !input.immediate,
    canceledAt: now,
  })

  return {
    ok: providerResult.ok,
    subscription: updated,
    executionMode: providerResult.executionMode,
  }
}
