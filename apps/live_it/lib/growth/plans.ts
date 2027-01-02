export const PLAN_IDS = ["free", "creator", "pro_studio"] as const
export type PlanId = (typeof PLAN_IDS)[number]

export const MAX_RESOLUTIONS = ["1080p", "2160p"] as const
export type MaxResolution = (typeof MAX_RESOLUTIONS)[number]

export interface PlanEntitlements {
  id: PlanId
  name: string
  tagline: string
  monthlyPriceUsd: number
  maxVideos: number
  maxUploadBytes: number
  storageQuotaBytes: number
  maxResolution: MaxResolution
  maxBitrateKbps: number
  maxConcurrentChannels: number
  maxMultistreamDestinations: number
  monthlyAiCredits: number
  removableBranding: boolean
  customShareSlugs: boolean
  viewerEmailReminders: boolean
  highlights: readonly string[]
}

const GB = 1024 * 1024 * 1024

export const PLAN_ORDER: Record<PlanId, number> = {
  free: 0,
  creator: 1,
  pro_studio: 2,
}

export const PLAN_ENTITLEMENTS: Record<PlanId, PlanEntitlements> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Try 24/7 cloud streaming to YouTube, Twitch, Kick, or custom RTMP with 10 free broadcast hours included per channel.",
    monthlyPriceUsd: 0,
    maxVideos: 10,
    maxUploadBytes: 2 * GB,
    storageQuotaBytes: 10 * GB,
    maxResolution: "1080p",
    maxBitrateKbps: 4500,
    maxConcurrentChannels: 1,
    maxMultistreamDestinations: 1,
    monthlyAiCredits: 25,
    removableBranding: false,
    customShareSlugs: true,
    viewerEmailReminders: true,
    highlights: [
      "10 hours free cloud streaming trial",
      "1 concurrent 24/7 channel · 1 destination",
      "10 GB media storage (up to 10 videos, 2 GB/file)",
      "Full HD 1080p up to 4,500 kbps",
      "Cloud video library & Browser Studio",
      "Shareable countdown watch page",
    ],
  },
  creator: {
    id: "creator",
    name: "Creator",
    tagline: "For creators running continuous 24/7 ambient, music, study, or scheduled rerun channels.",
    monthlyPriceUsd: 19,
    maxVideos: 50,
    maxUploadBytes: 5 * GB,
    storageQuotaBytes: 100 * GB,
    maxResolution: "1080p",
    maxBitrateKbps: 6000,
    maxConcurrentChannels: 1,
    maxMultistreamDestinations: 2,
    monthlyAiCredits: 250,
    removableBranding: true,
    customShareSlugs: true,
    viewerEmailReminders: true,
    highlights: [
      "30 days of 24/7 Full HD 1080p streaming (1 continuous channel)",
      "Up to 2 active destinations (YouTube, Twitch, Kick, Facebook, LinkedIn, or RTMP)",
      "100 GB media storage (up to 50 videos, 5 GB/file)",
      "24/7 cloud playlists & automated stream scheduling",
      "Brand Kits, live overlays & stream health auto-recovery",
      "Removable PermaRelay branding on countdown pages",
    ],
  },
  pro_studio: {
    id: "pro_studio",
    name: "Pro Studio",
    tagline: "Multi-channel 24/7 cloud studio for agencies, radio networks, and multi-platform creators.",
    monthlyPriceUsd: 49,
    maxVideos: 200,
    maxUploadBytes: 10 * GB,
    storageQuotaBytes: 500 * GB,
    maxResolution: "1080p",
    maxBitrateKbps: 8000,
    maxConcurrentChannels: 3,
    maxMultistreamDestinations: 5,
    monthlyAiCredits: 1000,
    removableBranding: true,
    customShareSlugs: true,
    viewerEmailReminders: true,
    highlights: [
      "30 days of 24/7 streaming across 3 concurrent channels (90+ channel-days/mo, 1080p)",
      "Up to 5 active multistream destinations (YouTube, Twitch, Kick, Facebook, LinkedIn, RTMP)",
      "500 GB media storage (up to 200 videos, 10 GB/file)",
      "Reusable Brand Kits, logo watermarks & countdowns",
      "Browser Studio recordings & live health telemetry",
      "Removable PermaRelay branding & priority support",
    ],
  },
}

export function isValidPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value)
}

export function normalizePlanId(value: unknown): PlanId {
  return isValidPlanId(value) ? value : "free"
}

export function getPlanEntitlements(planId: unknown): PlanEntitlements {
  return PLAN_ENTITLEMENTS[normalizePlanId(planId)]
}

export function listPlans(): PlanEntitlements[] {
  return PLAN_IDS.map((id) => PLAN_ENTITLEMENTS[id])
}

export function canRemoveBranding(planId: unknown): boolean {
  return getPlanEntitlements(planId).removableBranding
}

export function comparePlans(a: PlanId, b: PlanId): number {
  return PLAN_ORDER[a] - PLAN_ORDER[b]
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 GB"
  const tb = bytes / (1000 * GB)
  if (tb >= 1) return `${Number.isInteger(tb) ? tb : tb.toFixed(1)} TB`
  const gb = bytes / GB
  if (gb >= 1) return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`
  const mb = bytes / (1024 * 1024)
  return `${Math.round(mb)} MB`
}

export type PlanQuotaResource =
  | "videos"
  | "uploadBytes"
  | "storageBytes"
  | "concurrentChannels"
  | "multistreamDestinations"
  | "aiCredits"
  | "bitrateKbps"

export type PlanQuotaEvaluation =
  | { ok: true; limit: number; current: number; planId: PlanId }
  | { ok: false; limit: number; current: number; planId: PlanId; code: string; error: string }

export function evaluatePlanQuota(
  planId: unknown,
  resource: PlanQuotaResource,
  current: number,
  requestedDelta = 0,
): PlanQuotaEvaluation {
  const plan = getPlanEntitlements(planId)
  const projected = current + requestedDelta

  switch (resource) {
    case "videos": {
      if (projected > plan.maxVideos) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.maxVideos,
          current,
          code: "PLAN_VIDEO_LIMIT",
          error: `Your ${plan.name} plan includes up to ${plan.maxVideos} videos. Upgrade to add more.`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.maxVideos, current }
    }
    case "uploadBytes": {
      if (projected > plan.maxUploadBytes) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.maxUploadBytes,
          current,
          code: "PLAN_UPLOAD_SIZE_LIMIT",
          error: `Your ${plan.name} plan supports uploads up to ${formatStorageBytes(plan.maxUploadBytes)}.`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.maxUploadBytes, current }
    }
    case "storageBytes": {
      if (projected > plan.storageQuotaBytes) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.storageQuotaBytes,
          current,
          code: "PLAN_STORAGE_LIMIT",
          error: `Your ${plan.name} plan includes ${formatStorageBytes(plan.storageQuotaBytes)} of storage.`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.storageQuotaBytes, current }
    }
    case "concurrentChannels": {
      if (projected > plan.maxConcurrentChannels) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.maxConcurrentChannels,
          current,
          code: "PLAN_CONCURRENT_CHANNEL_LIMIT",
          error: `Your ${plan.name} plan supports ${plan.maxConcurrentChannels} concurrent 24/7 channel${plan.maxConcurrentChannels === 1 ? "" : "s"}.`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.maxConcurrentChannels, current }
    }
    case "multistreamDestinations": {
      if (projected > plan.maxMultistreamDestinations) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.maxMultistreamDestinations,
          current,
          code: "PLAN_DESTINATION_LIMIT",
          error: `Your ${plan.name} plan includes up to ${plan.maxMultistreamDestinations} multistream destination${plan.maxMultistreamDestinations === 1 ? "" : "s"}.`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.maxMultistreamDestinations, current }
    }
    case "aiCredits": {
      if (projected > plan.monthlyAiCredits) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.monthlyAiCredits,
          current,
          code: "PLAN_AI_CREDITS_LIMIT",
          error: `Your ${plan.name} plan includes ${plan.monthlyAiCredits} monthly AI credits.`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.monthlyAiCredits, current }
    }
    case "bitrateKbps": {
      if (projected > plan.maxBitrateKbps) {
        return {
          ok: false,
          planId: plan.id,
          limit: plan.maxBitrateKbps,
          current,
          code: "PLAN_BITRATE_LIMIT",
          error: `Your ${plan.name} plan supports up to ${plan.maxBitrateKbps} kbps (${plan.maxResolution}).`,
        }
      }
      return { ok: true, planId: plan.id, limit: plan.maxBitrateKbps, current }
    }
  }
}

export function resolvePlanIdFromRecord(record: { planId?: string | null } | null | undefined): PlanId {
  return normalizePlanId(record?.planId)
}
