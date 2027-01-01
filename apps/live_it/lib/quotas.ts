import { db } from "@liveit/db"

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

function formatBytesLimit(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024)
  if (gb >= 1) {
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`
  }
  const mb = bytes / (1024 * 1024)
  return `${Math.round(mb)} MB`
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

  const maxUploadBytes = parsePositiveInt(
    process.env.MAX_UPLOAD_BYTES,
    MAX_UPLOAD_BYTES,
  )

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
        error: `This file exceeds the maximum upload size of ${formatBytesLimit(maxUploadBytes)}. Please choose a smaller video file.`,
      }
    }
  }

  const maxVideosPerUser = parsePositiveInt(
    process.env.MAX_VIDEOS_PER_USER,
    MAX_VIDEOS_PER_USER,
  )

  const currentVideoCount = await db.video.count({
    where: {
      userId,
      status: { not: "deleted" },
    },
  })

  if (currentVideoCount >= maxVideosPerUser) {
    return {
      ok: false,
      code: "VIDEO_LIMIT_REACHED",
      error: `You have reached the beta library limit of ${maxVideosPerUser} videos. Delete an existing video before uploading a new one.`,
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

  const maxPerUser = parsePositiveInt(
    process.env.MAX_CONCURRENT_STREAMS_PER_USER,
    MAX_CONCURRENT_STREAMS_PER_USER,
  )

  const userActiveStreams = await db.video.count({
    where: {
      userId,
      status: "streaming",
    },
  })

  if (userActiveStreams >= maxPerUser) {
    return {
      ok: false,
      code: "USER_CONCURRENT_STREAM_LIMIT",
      error:
        maxPerUser === 1
          ? "You already have a live broadcast running. Stop your current stream before starting another."
          : `You have reached your limit of ${maxPerUser} concurrent live streams. Stop an active stream before starting another.`,
    }
  }

  return { ok: true }
}
