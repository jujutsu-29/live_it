import { z } from "zod"
import { PLAN_IDS, type MaxResolution, type PlanId } from "../growth/plans"

export const BILLING_PROVIDERS = ["razorpay", "stripe"] as const
export type BillingProvider = (typeof BILLING_PROVIDERS)[number]

export const BILLING_MODES = ["test", "live"] as const
export type BillingMode = (typeof BILLING_MODES)[number]

export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "canceled",
] as const
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number]

export const BILLING_CURRENCIES = ["INR", "USD"] as const
export type BillingCurrency = (typeof BILLING_CURRENCIES)[number]

export interface PlanPricing {
  planId: PlanId
  inrMonthly: number
  usdMonthly: number
  inrDisplay: string
  usdDisplay: string
}

export const PLAN_PRICING: Record<PlanId, PlanPricing> = {
  free: {
    planId: "free",
    inrMonthly: 0,
    usdMonthly: 0,
    inrDisplay: "₹0",
    usdDisplay: "$0",
  },
  creator: {
    planId: "creator",
    inrMonthly: 1499,
    usdMonthly: 19,
    inrDisplay: "₹1,499",
    usdDisplay: "$19",
  },
  pro_studio: {
    planId: "pro_studio",
    inrMonthly: 3999,
    usdMonthly: 49,
    inrDisplay: "₹3,999",
    usdDisplay: "$49",
  },
}

export interface SubscriptionRecord {
  id: string
  userId: string
  provider: BillingProvider
  providerCustomerId: string | null
  providerSubscriptionId: string | null
  planId: PlanId
  status: SubscriptionStatus
  currency: BillingCurrency
  mode: BillingMode
  currentPeriodStart: Date | null
  currentPeriodEnd: Date | null
  cancelAtPeriodEnd: boolean
  canceledAt: Date | null
  graceUntil: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface BillingWebhookEventRecord {
  id: string
  provider: BillingProvider
  eventId: string
  eventType: string
  userId: string | null
  payloadHash: string | null
  processedAt: Date
}

export interface NormalizedBillingEvent {
  provider: BillingProvider
  eventId: string
  eventType: string
  userId: string | null
  planId: PlanId | null
  status: SubscriptionStatus | null
  providerCustomerId: string | null
  providerSubscriptionId: string | null
  currency: BillingCurrency
  mode: BillingMode
  currentPeriodStart: Date | null
  currentPeriodEnd: Date | null
  cancelAtPeriodEnd: boolean | null
  canceledAt: Date | null
  rawHash: string
}

export interface RazorpaySubscriptionCheckoutConfig {
  keyId: string
  subscriptionId: string
  prefill: {
    name?: string
    email?: string
    contact?: string
  }
}

export interface CheckoutSessionInput {
  userId: string
  userName?: string | null
  userEmail?: string | null
  userPhone?: string | null
  provider: BillingProvider
  planId: Exclude<PlanId, "free">
  successUrl: string
  cancelUrl: string
}

export interface CheckoutSessionResult {
  provider: BillingProvider
  mode: BillingMode
  executionMode: "live_api" | "mock"
  sessionId: string
  url: string
  planId: Exclude<PlanId, "free">
  currency: BillingCurrency
  amount: number
  razorpayCheckout?: RazorpaySubscriptionCheckoutConfig
}

export interface PortalSessionInput {
  userId: string
  provider: BillingProvider
  providerCustomerId?: string | null
  providerSubscriptionId?: string | null
  returnUrl: string
}

export interface PortalSessionResult {
  provider: BillingProvider
  mode: BillingMode
  executionMode: "live_api" | "mock"
  sessionId: string
  url: string
}

export interface EffectiveUserQuotas {
  userId: string
  planId: PlanId
  planName: string
  subscriptionStatus: SubscriptionStatus | "free"
  isPaidActive: boolean
  isGracePeriod: boolean
  preservesExistingData: true
  maxVideos: number
  maxUploadBytes: number
  storageQuotaBytes: number
  maxConcurrentChannels: number
  maxMultistreamDestinations: number
  monthlyAiCredits: number
  maxBitrateKbps: number
  maxResolution: MaxResolution
  removableBranding: boolean
}

export interface BillingSummaryResponse {
  storageReady: boolean
  mode: BillingMode
  defaultProvider: BillingProvider
  providers: {
    razorpay: { configured: boolean; mode: BillingMode; currency: "INR" }
    stripe: { configured: boolean; mode: BillingMode; currency: "USD" }
  }
  subscription: {
    id: string | null
    provider: BillingProvider | null
    planId: PlanId
    planName: string
    status: SubscriptionStatus | "free"
    currency: BillingCurrency
    currentPeriodEnd: string | null
    cancelAtPeriodEnd: boolean
    canceledAt: string | null
    isGracePeriod: boolean
  }
  quotas: EffectiveUserQuotas
  plans: Array<{
    id: PlanId
    name: string
    tagline: string
    inrMonthly: number
    usdMonthly: number
    inrDisplay: string
    usdDisplay: string
    maxVideos: number
    maxConcurrentChannels: number
    maxMultistreamDestinations: number
    storageQuotaBytes: number
    maxResolution: MaxResolution
    maxBitrateKbps: number
    monthlyAiCredits: number
    removableBranding: boolean
    highlights: readonly string[]
  }>
}

export const checkoutRequestSchema = z.object({
  planId: z.enum(PLAN_IDS).refine((val): val is Exclude<PlanId, "free"> => val !== "free", {
    message: "Please choose Creator or Pro Studio to start checkout.",
  }),
  provider: z.enum(BILLING_PROVIDERS).default("razorpay"),
  customerPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid mobile number (10-15 digits).")
    .optional(),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
})

export const portalActionSchema = z.object({
  action: z.enum(["portal", "cancel"]).default("portal"),
  provider: z.enum(BILLING_PROVIDERS).optional(),
  immediate: z.boolean().optional(),
  returnUrl: z.string().url().optional(),
})

/**
 * Typed Prisma delegate shape so apps/live_it compiles with `tsc --noEmit`
 * before the Subscription / BillingWebhookEvent migration is applied.
 */
export interface SubscriptionDelegate {
  findUnique(args: {
    where: { userId: string } | { providerSubscriptionId: string }
  }): Promise<SubscriptionRecord | null>
  upsert(args: {
    where: { userId: string }
    create: Omit<SubscriptionRecord, "id" | "createdAt" | "updatedAt">
    update: Partial<Omit<SubscriptionRecord, "id" | "userId" | "createdAt" | "updatedAt">>
  }): Promise<SubscriptionRecord>
  update(args: {
    where: { userId: string }
    data: Partial<Omit<SubscriptionRecord, "id" | "userId" | "createdAt" | "updatedAt">>
  }): Promise<SubscriptionRecord>
}

export interface BillingWebhookEventDelegate {
  findUnique(args: {
    where: {
      provider_eventId: {
        provider: BillingProvider
        eventId: string
      }
    }
  }): Promise<BillingWebhookEventRecord | null>
  create(args: {
    data: Omit<BillingWebhookEventRecord, "id" | "processedAt">
  }): Promise<BillingWebhookEventRecord>
}

export interface BillingPrismaClient {
  subscription?: SubscriptionDelegate
  billingWebhookEvent?: BillingWebhookEventDelegate
}
