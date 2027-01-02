import { db } from "@liveit/db"
import {
  createPrismaBillingStore,
  resolveEffectiveUserQuotas,
} from "./billing/subscriptions"
import { evaluatePlanQuota, formatStorageBytes } from "./growth/plans"

const DEFAULT_MAX_VIDEOS_PER_USER = 10
const DEFAULT_MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB
const DEFAULT_MAX_CONCURRENT_STREAMS_PER_USER = 1

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export const MAX_VIDEOS_PER_USER = parsePositiveInt(
  process.env.MAX_VIDEOS_PER_USER,
  DEFAULT_MAX_VIDEOS_PER_USER,
)

export const MAX_UPLOAD_BYTES = parsePositiveInt(
  process.env.MAX_UPLOAD_BYTES,
  DEFAULT_MAX_UPLOAD_BYTES,
)

export const MAX_CONCURRENT_STREAMS_PER_USER = parsePositiveInt(
  process.env.MAX_CONCURRENT_STREAMS_PER_USER,
  DEFAULT_MAX_CONCURRENT_STREAMS_PER_USER,
)

export type QuotaCheckResult =
  | { ok: true }
  | { ok: false; error: string; code: string }

export function parseVideoSizeBytes(raw: string | null | undefined): number {
  if (!raw) return 0
  const trimmed = raw.trim()
  if (!trimmed) return 0
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const n = Number.parseFloat(trimmed)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
  }
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb)$/i)
  if (!match) return 0
  const value = Number.parseFloat(match[1])
  if (!Number.isFinite(value) || value <= 0) return 0
  const unit = match[2].toLowerCase()
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1024,
    mb: 1024 * 1024,
    gb: 1024 * 1024 * 1024,
    tb: 1024 * 1024 * 1024 * 1024,
  }
  return Math.round(value * (multipliers[unit] ?? 1))
}

export async function assertUploadQuota(
  userId: string,
  fileSizeBytes?: number,
): Promise<QuotaCheckResult> {
  if (!userId) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "You must be signed in to upload videos.",
    }
  }

  const effective = await resolveEffectiveUserQuotas(
    userId,
    createPrismaBillingStore(db),
  )

  const maxUploadBytes = effective.maxUploadBytes
  const maxVideosPerUser = effective.maxVideos
  const storageQuotaBytes = effective.storageQuotaBytes

  if (fileSizeBytes !== undefined) {
    if (!Number.isFinite(fileSizeBytes) || fileSizeBytes < 0) {
      return {
        ok: false,
        code: "INVALID_FILE_SIZE",
        error: "Invalid file size provided.",
      }
    }

    if (fileSizeBytes > maxUploadBytes) {
      return {
        ok: false,
        code: "UPLOAD_SIZE_LIMIT_EXCEEDED",
        error: `Your ${effective.planName} plan supports uploads up to ${formatStorageBytes(maxUploadBytes)}. Upgrade on Billing & Plans for larger files.`,
      }
    }
  }

  const videos = await db.video.findMany({
    where: {
      userId,
      status: { not: "deleted" },
    },
    select: {
      size: true,
    },
  })

  if (videos.length >= maxVideosPerUser) {
    return {
      ok: false,
      code: "VIDEO_LIMIT_REACHED",
      error: `Your ${effective.planName} plan includes up to ${maxVideosPerUser} videos. Delete an existing video or upgrade on Billing & Plans.`,
    }
  }

  if (fileSizeBytes !== undefined && fileSizeBytes > 0) {
    const usedBytes = videos.reduce(
      (sum, row) => sum + parseVideoSizeBytes(row.size),
      0,
    )
    if (usedBytes + fileSizeBytes > storageQuotaBytes) {
      return {
        ok: false,
        code: "STORAGE_QUOTA_EXCEEDED",
        error: `This upload exceeds your ${effective.planName} storage limit of ${formatStorageBytes(storageQuotaBytes)}. Delete older videos or upgrade on Billing & Plans.`,
      }
    }
  }

  return { ok: true }
}

export async function assertStreamStartQuota(
  userId: string,
): Promise<QuotaCheckResult> {
  if (!userId) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "You must be signed in to start a broadcast.",
    }
  }

  const [effective, userActiveStreams] = await Promise.all([
    resolveEffectiveUserQuotas(userId, createPrismaBillingStore(db)),
    db.video.count({
      where: {
        userId,
        status: "streaming",
      },
    }),
  ])

  const maxPerUser = effective.maxConcurrentChannels

  if (userActiveStreams >= maxPerUser) {
    return {
      ok: false,
      code: "USER_CONCURRENT_STREAM_LIMIT",
      error:
        maxPerUser === 1
          ? `Your ${effective.planName} plan supports 1 live broadcast at a time. Stop your current stream or upgrade to Pro Studio for up to 3 concurrent channels.`
          : `Your ${effective.planName} plan supports up to ${maxPerUser} concurrent live streams. Stop an active stream before starting another.`,
    }
  }

  return { ok: true }
}

export async function assertDestinationQuota(
  userId: string,
  additionalEnabled = 1,
): Promise<QuotaCheckResult> {
  if (!userId) {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "You must be signed in to manage destinations.",
    }
  }

  if (additionalEnabled <= 0) {
    return { ok: true }
  }

  const [effective, currentEnabled] = await Promise.all([
    resolveEffectiveUserQuotas(userId, createPrismaBillingStore(db)),
    db.streamDestination.count({
      where: {
        userId,
        isEnabled: true,
      },
    }),
  ])

  const check = evaluatePlanQuota(
    effective.planId,
    "multistreamDestinations",
    currentEnabled,
    additionalEnabled,
  )

  if (!check.ok) {
    return {
      ok: false,
      code: check.code,
      error: check.error,
    }
  }

  return { ok: true }
}
