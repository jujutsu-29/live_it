import { createHash } from "node:crypto"
import type { PlanId } from "./growth/plans"

export const DEFAULT_FREE_STREAM_MINUTES_LIMIT = 600 // 10 free hours
export const DEFAULT_CREATOR_MONTHLY_MINUTES_LIMIT = 45000 // 750h/mo (1x 24/7 channel)
export const DEFAULT_PRO_MONTHLY_MINUTES_LIMIT = 135000 // 2,250h/mo (3x 24/7 channels)
export const DEFAULT_LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB = 2700 // 90% of 3 TB ($12/mo Lightsail)
export const DEFAULT_STREAM_BITRATE_MBPS = 4.5
export const NOTIFICATION_COOLDOWN_MS = 24 * 60 * 60 * 1000 // 24 hours

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number.parseFloat(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export const FREE_STREAM_MINUTES_LIMIT = parsePositiveNumber(
  process.env.FREE_STREAM_MINUTES_LIMIT,
  DEFAULT_FREE_STREAM_MINUTES_LIMIT,
)

export const CREATOR_MONTHLY_MINUTES_LIMIT = parsePositiveNumber(
  process.env.CREATOR_MONTHLY_MINUTES_LIMIT,
  DEFAULT_CREATOR_MONTHLY_MINUTES_LIMIT,
)

export const PRO_MONTHLY_MINUTES_LIMIT = parsePositiveNumber(
  process.env.PRO_MONTHLY_MINUTES_LIMIT,
  DEFAULT_PRO_MONTHLY_MINUTES_LIMIT,
)

export const LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB = parsePositiveNumber(
  process.env.LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB,
  DEFAULT_LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB,
)

export type QuotaEnv = Record<string, string | undefined>

export function resolveFreeStreamMinutesLimit(env: QuotaEnv = process.env): number {
  return parsePositiveNumber(env.FREE_STREAM_MINUTES_LIMIT, DEFAULT_FREE_STREAM_MINUTES_LIMIT)
}

export function resolvePaidMonthlyMinutesLimit(
  planId: PlanId,
  env: QuotaEnv = process.env,
): number {
  if (planId === "pro_studio") {
    return parsePositiveNumber(env.PRO_MONTHLY_MINUTES_LIMIT, DEFAULT_PRO_MONTHLY_MINUTES_LIMIT)
  }
  if (planId === "creator") {
    return parsePositiveNumber(
      env.CREATOR_MONTHLY_MINUTES_LIMIT,
      DEFAULT_CREATOR_MONTHLY_MINUTES_LIMIT,
    )
  }
  return resolveFreeStreamMinutesLimit(env)
}

export function resolveLightsailTransferCapGb(env: QuotaEnv = process.env): number {
  return parsePositiveNumber(
    env.LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB,
    DEFAULT_LIGHTSAIL_MONTHLY_TRANSFER_CAP_GB,
  )
}

export type QuotaKeyType = "user" | "youtube" | "streamkey"

export interface ChannelQuotaUsageRecord {
  id: string
  quotaKey: string
  keyType: QuotaKeyType | string
  freeMinutesUsed: number
  paidMinutesUsed: number
  estimatedGbUsed: number
  lastUserId: string | null
  lastStreamedAt: Date | null
  lastNotifiedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface MonthlyTransferUsageRecord {
  id: string
  monthKey: string
  estimatedGbUsed: number
  alertSent80At: Date | null
  alertSent100At: Date | null
  createdAt: Date
  updatedAt: Date
}

// Typed Prisma delegate adapters so `tsc --noEmit` exits 0 even before `prisma generate` runs
export interface ChannelQuotaUsageDelegate {
  findMany(args: { where: { quotaKey: { in: string[] } } }): Promise<ChannelQuotaUsageRecord[]>
  findUnique(args: { where: { quotaKey: string } }): Promise<ChannelQuotaUsageRecord | null>
  upsert(args: {
    where: { quotaKey: string }
    create: Partial<ChannelQuotaUsageRecord> & { quotaKey: string; keyType: string }
    update: Partial<ChannelQuotaUsageRecord>
  }): Promise<ChannelQuotaUsageRecord>
  updateMany(args: {
    where: { quotaKey: { in: string[] } }
    data: Partial<ChannelQuotaUsageRecord>
  }): Promise<{ count: number }>
}

export interface MonthlyTransferUsageDelegate {
  findUnique(args: { where: { monthKey: string } }): Promise<MonthlyTransferUsageRecord | null>
  upsert(args: {
    where: { monthKey: string }
    create: Partial<MonthlyTransferUsageRecord> & { monthKey: string }
    update: Partial<MonthlyTransferUsageRecord>
  }): Promise<MonthlyTransferUsageRecord>
}

interface ChannelQuotaPrismaClient {
  channelQuotaUsage?: ChannelQuotaUsageDelegate
  monthlyTransferUsage?: MonthlyTransferUsageDelegate
}

export function getChannelQuotaUsageDelegate(client: unknown): ChannelQuotaUsageDelegate | null {
  const delegate = (client as ChannelQuotaPrismaClient | null | undefined)?.channelQuotaUsage
  if (!delegate || typeof delegate.findMany !== "function") {
    return null
  }
  return delegate
}

export function getMonthlyTransferUsageDelegate(
  client: unknown,
): MonthlyTransferUsageDelegate | null {
  const delegate = (client as ChannelQuotaPrismaClient | null | undefined)?.monthlyTransferUsage
  if (!delegate || typeof delegate.findUnique !== "function") {
    return null
  }
  return delegate
}

export interface ChannelQuotaStore {
  readonly storageReady: boolean
  findUsageByKeys(quotaKeys: string[]): Promise<ChannelQuotaUsageRecord[]>
  upsertUsageIncrement(input: {
    quotaKey: string
    keyType: QuotaKeyType
    freeMinutesDelta: number
    paidMinutesDelta: number
    estimatedGbDelta: number
    userId: string
    now: Date
  }): Promise<ChannelQuotaUsageRecord>
  markNotified(quotaKeys: string[], now: Date): Promise<void>
  findMonthlyTransfer(monthKey: string): Promise<MonthlyTransferUsageRecord | null>
  incrementMonthlyTransfer(
    monthKey: string,
    estimatedGbDelta: number,
    now: Date,
  ): Promise<MonthlyTransferUsageRecord>
  markTransferAlertSent(
    monthKey: string,
    level: "80" | "100",
    now: Date,
  ): Promise<MonthlyTransferUsageRecord>
}

export function inferQuotaKeyType(quotaKey: string): QuotaKeyType {
  if (quotaKey.startsWith("youtube:")) return "youtube"
  if (quotaKey.startsWith("streamkey:")) return "streamkey"
  return "user"
}

export function createPrismaChannelQuotaStore(client: unknown): ChannelQuotaStore {
  const usageDelegate = getChannelQuotaUsageDelegate(client)
  const transferDelegate = getMonthlyTransferUsageDelegate(client)
  const storageReady = Boolean(usageDelegate && transferDelegate)

  return {
    storageReady,
    async findUsageByKeys(quotaKeys) {
      if (!usageDelegate || quotaKeys.length === 0) return []
      return usageDelegate.findMany({ where: { quotaKey: { in: quotaKeys } } })
    },
    async upsertUsageIncrement(input) {
      if (!usageDelegate) {
        throw new Error("Channel quota usage storage is not initialized.")
      }
      const existing = await usageDelegate.findUnique({ where: { quotaKey: input.quotaKey } })
      const freeMinutesUsed = (existing?.freeMinutesUsed ?? 0) + input.freeMinutesDelta
      const paidMinutesUsed = (existing?.paidMinutesUsed ?? 0) + input.paidMinutesDelta
      const estimatedGbUsed = (existing?.estimatedGbUsed ?? 0) + input.estimatedGbDelta

      return usageDelegate.upsert({
        where: { quotaKey: input.quotaKey },
        create: {
          quotaKey: input.quotaKey,
          keyType: input.keyType,
          freeMinutesUsed,
          paidMinutesUsed,
          estimatedGbUsed,
          lastUserId: input.userId,
          lastStreamedAt: input.now,
        },
        update: {
          freeMinutesUsed,
          paidMinutesUsed,
          estimatedGbUsed,
          lastUserId: input.userId,
          lastStreamedAt: input.now,
        },
      })
    },
    async markNotified(quotaKeys, now) {
      if (!usageDelegate || quotaKeys.length === 0) return
      await usageDelegate.updateMany({
        where: { quotaKey: { in: quotaKeys } },
        data: { lastNotifiedAt: now },
      })
    },
    async findMonthlyTransfer(monthKey) {
      if (!transferDelegate) return null
      return transferDelegate.findUnique({ where: { monthKey } })
    },
    async incrementMonthlyTransfer(monthKey, estimatedGbDelta, now) {
      if (!transferDelegate) {
        throw new Error("Monthly transfer usage storage is not initialized.")
      }
      const existing = await transferDelegate.findUnique({ where: { monthKey } })
      const estimatedGbUsed = (existing?.estimatedGbUsed ?? 0) + estimatedGbDelta
      return transferDelegate.upsert({
        where: { monthKey },
        create: {
          monthKey,
          estimatedGbUsed,
          updatedAt: now,
        },
        update: {
          estimatedGbUsed,
          updatedAt: now,
        },
      })
    },
    async markTransferAlertSent(monthKey, level, now) {
      if (!transferDelegate) {
        throw new Error("Monthly transfer usage storage is not initialized.")
      }
      const existing = await transferDelegate.findUnique({ where: { monthKey } })
      const patch = level === "100" ? { alertSent100At: now } : { alertSent80At: now }
      return transferDelegate.upsert({
        where: { monthKey },
        create: {
          monthKey,
          estimatedGbUsed: existing?.estimatedGbUsed ?? 0,
          ...patch,
          updatedAt: now,
        },
        update: {
          ...patch,
          updatedAt: now,
        },
      })
    },
  }
}

export function createInMemoryChannelQuotaStore(): ChannelQuotaStore & {
  usage: Map<string, ChannelQuotaUsageRecord>
  monthlyTransfer: Map<string, MonthlyTransferUsageRecord>
} {
  const usage = new Map<string, ChannelQuotaUsageRecord>()
  const monthlyTransfer = new Map<string, MonthlyTransferUsageRecord>()

  return {
    storageReady: true,
    usage,
    monthlyTransfer,
    async findUsageByKeys(quotaKeys) {
      const results: ChannelQuotaUsageRecord[] = []
      for (const key of quotaKeys) {
        const record = usage.get(key)
        if (record) results.push(record)
      }
      return results
    },
    async upsertUsageIncrement(input) {
      const existing = usage.get(input.quotaKey)
      const record: ChannelQuotaUsageRecord = {
        id: existing?.id ?? `cq_${usage.size + 1}`,
        quotaKey: input.quotaKey,
        keyType: input.keyType,
        freeMinutesUsed: (existing?.freeMinutesUsed ?? 0) + input.freeMinutesDelta,
        paidMinutesUsed: (existing?.paidMinutesUsed ?? 0) + input.paidMinutesDelta,
        estimatedGbUsed: (existing?.estimatedGbUsed ?? 0) + input.estimatedGbDelta,
        lastUserId: input.userId,
        lastStreamedAt: input.now,
        lastNotifiedAt: existing?.lastNotifiedAt ?? null,
        createdAt: existing?.createdAt ?? input.now,
        updatedAt: input.now,
      }
      usage.set(input.quotaKey, record)
      return record
    },
    async markNotified(quotaKeys, now) {
      for (const key of quotaKeys) {
        const existing = usage.get(key)
        if (existing) {
          usage.set(key, { ...existing, lastNotifiedAt: now, updatedAt: now })
        } else {
          usage.set(key, {
            id: `cq_${usage.size + 1}`,
            quotaKey: key,
            keyType: inferQuotaKeyType(key),
            freeMinutesUsed: 0,
            paidMinutesUsed: 0,
            estimatedGbUsed: 0,
            lastUserId: null,
            lastStreamedAt: null,
            lastNotifiedAt: now,
            createdAt: now,
            updatedAt: now,
          })
        }
      }
    },
    async findMonthlyTransfer(monthKey) {
      return monthlyTransfer.get(monthKey) ?? null
    },
    async incrementMonthlyTransfer(monthKey, estimatedGbDelta, now) {
      const existing = monthlyTransfer.get(monthKey)
      const record: MonthlyTransferUsageRecord = {
        id: existing?.id ?? `mt_${monthKey}`,
        monthKey,
        estimatedGbUsed: (existing?.estimatedGbUsed ?? 0) + estimatedGbDelta,
        alertSent80At: existing?.alertSent80At ?? null,
        alertSent100At: existing?.alertSent100At ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      monthlyTransfer.set(monthKey, record)
      return record
    },
    async markTransferAlertSent(monthKey, level, now) {
      const existing = monthlyTransfer.get(monthKey)
      const record: MonthlyTransferUsageRecord = {
        id: existing?.id ?? `mt_${monthKey}`,
        monthKey,
        estimatedGbUsed: existing?.estimatedGbUsed ?? 0,
        alertSent80At: level === "80" ? now : existing?.alertSent80At ?? null,
        alertSent100At: level === "100" ? now : existing?.alertSent100At ?? null,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      monthlyTransfer.set(monthKey, record)
      return record
    },
  }
}

/**
 * Deterministic SHA-256 hash of a normalized stream key.
 * Raw stream keys MUST NEVER be stored in quota tables or logged.
 */
export function hashStreamKey(rawStreamKey: string): string {
  const normalized = rawStreamKey.trim().toLowerCase()
  return createHash("sha256").update(normalized).digest("hex")
}

export function buildChannelQuotaKeys(input: {
  youtubeChannelId?: string | null
  rawStreamKey?: string | null
}): string[] {
  const keys = new Set<string>()
  const channelId = input.youtubeChannelId?.trim()
  if (channelId) {
    keys.add(`youtube:${channelId}`)
  }
  const streamKey = input.rawStreamKey?.trim()
  if (streamKey) {
    keys.add(`streamkey:${hashStreamKey(streamKey)}`)
  }
  return Array.from(keys)
}

export function getCurrentMonthKey(now: Date = new Date()): string {
  const year = now.getUTCFullYear()
  const month = String(now.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

export function estimateOutboundTransferGb(
  minutes: number,
  bitrateMbps: number = DEFAULT_STREAM_BITRATE_MBPS,
): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0
  if (!Number.isFinite(bitrateMbps) || bitrateMbps <= 0) return 0
  return (minutes * bitrateMbps) / 8000
}

export interface NotificationResult {
  sent: boolean
  deduplicated: boolean
  channel: "resend" | "webhook" | "fallback"
  error?: string
}

function shouldSkipNotification(
  records: ChannelQuotaUsageRecord[],
  now: Date,
  cooldownMs: number = NOTIFICATION_COOLDOWN_MS,
): boolean {
  return records.some(
    (record) =>
      record.lastNotifiedAt instanceof Date &&
      now.getTime() - record.lastNotifiedAt.getTime() < cooldownMs,
  )
}

function redactKeyLabel(key: string): string {
  if (key.startsWith("streamkey:")) {
    return `streamkey:${key.slice("streamkey:".length, "streamkey:".length + 8)}...`
  }
  return key
}

export async function sendQuotaExhaustedEmail(input: {
  to?: string | null
  userId: string
  reason: string
  remainingMinutes: number
  exhaustedKeys: string[]
  store?: ChannelQuotaStore
  env?: QuotaEnv
  now?: Date
  fetchImpl?: typeof fetch
  cooldownMs?: number
}): Promise<NotificationResult> {
  const env = input.env ?? process.env
  const now = input.now ?? new Date()
  const fetchFn = input.fetchImpl ?? fetch

  if (input.store?.storageReady && input.exhaustedKeys.length > 0) {
    const existing = await input.store.findUsageByKeys(input.exhaustedKeys)
    if (shouldSkipNotification(existing, now, input.cooldownMs)) {
      return { sent: false, deduplicated: true, channel: "fallback" }
    }
  }

  const safeKeys = input.exhaustedKeys.map(redactKeyLabel)
  const subject = "Your free PermaRelay streaming hours are exhausted"
  const textBody = [
    "Your free streaming allowance on PermaRelay has been exhausted.",
    `Reason: ${input.reason}`,
    `Remaining minutes: ${input.remainingMinutes}`,
    `Affected keys: ${safeKeys.join(", ") || "user"}`,
    "Upgrade to the Creator or Pro Studio plan to continue streaming on this channel.",
  ].join("\n")

  const resendApiKey = env.RESEND_API_KEY?.trim()
  const webhookUrl = env.QUOTA_ALERT_WEBHOOK_URL?.trim()

  let result: NotificationResult = {
    sent: false,
    deduplicated: false,
    channel: "fallback",
  }

  if (resendApiKey && input.to) {
    try {
      const response = await fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.QUOTA_ALERT_FROM_EMAIL?.trim() || "alerts@permarelay.co.in",
          to: input.to,
          subject,
          text: textBody,
        }),
      })
      if (response.ok) {
        result = { sent: true, deduplicated: false, channel: "resend" }
      } else {
        result = {
          sent: false,
          deduplicated: false,
          channel: "resend",
          error: `Resend responded with status ${response.status}`,
        }
      }
    } catch (error) {
      result = {
        sent: false,
        deduplicated: false,
        channel: "resend",
        error: error instanceof Error ? error.message : "Failed to send Resend alert",
      }
    }
  } else if (webhookUrl) {
    try {
      const response = await fetchFn(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "quota_exhausted",
          userId: input.userId,
          to: input.to ?? null,
          reason: input.reason,
          remainingMinutes: input.remainingMinutes,
          exhaustedKeys: safeKeys,
          timestamp: now.toISOString(),
        }),
      })
      if (response.ok) {
        result = { sent: true, deduplicated: false, channel: "webhook" }
      } else {
        result = {
          sent: false,
          deduplicated: false,
          channel: "webhook",
          error: `Webhook responded with status ${response.status}`,
        }
      }
    } catch (error) {
      result = {
        sent: false,
        deduplicated: false,
        channel: "webhook",
        error: error instanceof Error ? error.message : "Failed to send webhook alert",
      }
    }
  }

  // Always record lastNotifiedAt (when storage is ready) so fallback mode also deduplicates
  if (input.store?.storageReady && input.exhaustedKeys.length > 0) {
    await input.store.markNotified(input.exhaustedKeys, now)
  }

  return result
}

async function maybeSendOperatorTransferAlert(input: {
  monthKey: string
  estimatedGbUsed: number
  capGb: number
  store: ChannelQuotaStore
  env: QuotaEnv
  now: Date
  fetchImpl: typeof fetch
}): Promise<{ triggered: boolean; level?: "80" | "100"; channel?: "webhook" | "resend" | "fallback" }> {
  const ratio = input.capGb > 0 ? input.estimatedGbUsed / input.capGb : 0
  if (ratio < 0.8) {
    return { triggered: false }
  }

  const record = await input.store.findMonthlyTransfer(input.monthKey)
  const level: "80" | "100" = ratio >= 1 ? "100" : "80"
  if (level === "100" && record?.alertSent100At) {
    return { triggered: false }
  }
  if (level === "80" && record?.alertSent80At) {
    return { triggered: false }
  }

  const webhookUrl = input.env.QUOTA_ALERT_WEBHOOK_URL?.trim()
  const resendApiKey = input.env.RESEND_API_KEY?.trim()
  const operatorEmail = input.env.QUOTA_OPERATOR_EMAIL?.trim()
  let channel: "webhook" | "resend" | "fallback" = "fallback"

  if (webhookUrl) {
    try {
      const response = await input.fetchImpl(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "lightsail_transfer_alert",
          level,
          monthKey: input.monthKey,
          estimatedGbUsed: Number(input.estimatedGbUsed.toFixed(2)),
          capGb: input.capGb,
          percentUsed: Number((ratio * 100).toFixed(1)),
          timestamp: input.now.toISOString(),
        }),
      })
      if (response.ok) channel = "webhook"
    } catch {
      // Non-fatal alert error
    }
  } else if (resendApiKey && operatorEmail) {
    try {
      const response = await input.fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: input.env.QUOTA_ALERT_FROM_EMAIL?.trim() || "alerts@permarelay.co.in",
          to: operatorEmail,
          subject: `[PermaRelay] Lightsail transfer at ${level}% (${input.monthKey})`,
          text: `Monthly outbound transfer reached ${input.estimatedGbUsed.toFixed(2)} GB / ${input.capGb} GB (${(ratio * 100).toFixed(1)}%).`,
        }),
      })
      if (response.ok) channel = "resend"
    } catch {
      // Non-fatal alert error
    }
  }

  await input.store.markTransferAlertSent(input.monthKey, level, input.now)
  return { triggered: true, level, channel }
}

export type ChannelStreamingQuotaResult =
  | {
      ok: true
      planId: PlanId
      remainingMinutes: number
      limitMinutes: number
      usedMinutes: number
      quotaKeys: string[]
      monthKey: string
      transferUsedGb: number
      transferCapGb: number
      operatorAlertTriggered: boolean
    }
  | {
      ok: false
      code:
        | "FREE_QUOTA_EXHAUSTED"
        | "PAID_QUOTA_EXHAUSTED"
        | "LIGHTSAIL_TRANSFER_CAP_REACHED"
      upgradeRequired: boolean
      remainingMinutes: number
      limitMinutes: number
      usedMinutes: number
      error: string
      exhaustedKeys: string[]
      emailNotified: boolean
      monthKey: string
      transferUsedGb: number
      transferCapGb: number
      operatorAlertTriggered: boolean
    }

export async function assertChannelStreamingQuota(input: {
  userId: string
  userEmail?: string | null
  youtubeChannelId?: string | null
  rawStreamKey?: string | null
  planId?: PlanId
  store: ChannelQuotaStore
  env?: QuotaEnv
  now?: Date
  fetchImpl?: typeof fetch
}): Promise<ChannelStreamingQuotaResult> {
  const env = input.env ?? process.env
  const now = input.now ?? new Date()
  const fetchImpl = input.fetchImpl ?? fetch
  const planId: PlanId = input.planId ?? "free"
  const isPaidPlan = planId === "creator" || planId === "pro_studio"
  const monthKey = getCurrentMonthKey(now)
  const transferCapGb = resolveLightsailTransferCapGb(env)

  const userKey = `user:${input.userId}`
  const destinationKeys = buildChannelQuotaKeys({
    youtubeChannelId: input.youtubeChannelId,
    rawStreamKey: input.rawStreamKey,
  })
  const quotaKeys = [userKey, ...destinationKeys]

  if (!input.store.storageReady) {
    const limitMinutes = isPaidPlan
      ? resolvePaidMonthlyMinutesLimit(planId, env)
      : resolveFreeStreamMinutesLimit(env)
    return {
      ok: true,
      planId,
      remainingMinutes: limitMinutes,
      limitMinutes,
      usedMinutes: 0,
      quotaKeys,
      monthKey,
      transferUsedGb: 0,
      transferCapGb,
      operatorAlertTriggered: false,
    }
  }

  const [usageRecords, transferRecord] = await Promise.all([
    input.store.findUsageByKeys(quotaKeys),
    input.store.findMonthlyTransfer(monthKey),
  ])

  const transferUsedGb = transferRecord?.estimatedGbUsed ?? 0
  const transferAlert = await maybeSendOperatorTransferAlert({
    monthKey,
    estimatedGbUsed: transferUsedGb,
    capGb: transferCapGb,
    store: input.store,
    env,
    now,
    fetchImpl,
  })

  if (!isPaidPlan) {
    const freeLimit = resolveFreeStreamMinutesLimit(env)
    const maxFreeUsed = usageRecords.reduce(
      (max, rec) => Math.max(max, rec.freeMinutesUsed),
      0,
    )
    const exhaustedKeys = usageRecords
      .filter((rec) => rec.freeMinutesUsed >= freeLimit)
      .map((rec) => rec.quotaKey)

    if (transferUsedGb >= transferCapGb) {
      return {
        ok: false,
        code: "LIGHTSAIL_TRANSFER_CAP_REACHED",
        upgradeRequired: true,
        remainingMinutes: Math.max(0, freeLimit - maxFreeUsed),
        limitMinutes: freeLimit,
        usedMinutes: maxFreeUsed,
        exhaustedKeys: [],
        emailNotified: false,
        monthKey,
        transferUsedGb,
        transferCapGb,
        operatorAlertTriggered: transferAlert.triggered,
        error:
          "Free-tier streaming is temporarily paused because the monthly bandwidth cap has been reached. Upgrade to Creator or Pro Studio for uninterrupted streaming.",
      }
    }

    if (exhaustedKeys.length > 0) {
      const alertResult = await sendQuotaExhaustedEmail({
        to: input.userEmail,
        userId: input.userId,
        reason: "FREE_QUOTA_EXHAUSTED",
        remainingMinutes: 0,
        exhaustedKeys,
        store: input.store,
        env,
        now,
        fetchImpl,
      })

      return {
        ok: false,
        code: "FREE_QUOTA_EXHAUSTED",
        upgradeRequired: true,
        remainingMinutes: 0,
        limitMinutes: freeLimit,
        usedMinutes: maxFreeUsed,
        exhaustedKeys,
        emailNotified: alertResult.sent,
        monthKey,
        transferUsedGb,
        transferCapGb,
        operatorAlertTriggered: transferAlert.triggered,
        error: `Free streaming limit of ${Math.round(freeLimit / 60)} hours has been exhausted for this account or YouTube channel. Upgrade to Creator or Pro Studio to keep streaming.`,
      }
    }

    return {
      ok: true,
      planId,
      remainingMinutes: Math.max(0, freeLimit - maxFreeUsed),
      limitMinutes: freeLimit,
      usedMinutes: maxFreeUsed,
      quotaKeys,
      monthKey,
      transferUsedGb,
      transferCapGb,
      operatorAlertTriggered: transferAlert.triggered,
    }
  }

  // Paid plan (creator / pro_studio): ignores prior free-tier exhaustion and free-tier Lightsail cap
  const paidLimit = resolvePaidMonthlyMinutesLimit(planId, env)
  const maxPaidUsed = usageRecords.reduce(
    (max, rec) => Math.max(max, rec.paidMinutesUsed),
    0,
  )
  const exhaustedPaidKeys = usageRecords
    .filter((rec) => rec.paidMinutesUsed >= paidLimit)
    .map((rec) => rec.quotaKey)

  if (exhaustedPaidKeys.length > 0) {
    return {
      ok: false,
      code: "PAID_QUOTA_EXHAUSTED",
      upgradeRequired: planId !== "pro_studio",
      remainingMinutes: 0,
      limitMinutes: paidLimit,
      usedMinutes: maxPaidUsed,
      exhaustedKeys: exhaustedPaidKeys,
      emailNotified: false,
      monthKey,
      transferUsedGb,
      transferCapGb,
      operatorAlertTriggered: transferAlert.triggered,
      error: `Monthly streaming allowance of ${Math.round(paidLimit / 60)} hours has been reached for your ${planId} plan.`,
    }
  }

  return {
    ok: true,
    planId,
    remainingMinutes: Math.max(0, paidLimit - maxPaidUsed),
    limitMinutes: paidLimit,
    usedMinutes: maxPaidUsed,
    quotaKeys,
    monthKey,
    transferUsedGb,
    transferCapGb,
    operatorAlertTriggered: transferAlert.triggered,
  }
}

export interface RecordStreamUsageResult {
  shouldStopStream: boolean
  reason?: "FREE_QUOTA_EXHAUSTED" | "PAID_QUOTA_EXHAUSTED"
  remainingMinutes: number
  limitMinutes: number
  usedMinutes: number
  estimatedGbAdded: number
  transferUsedGb: number
  transferCapGb: number
  emailNotified: boolean
  operatorAlertTriggered: boolean
  quotaKeys: string[]
}

export async function recordStreamUsageAndCheckLimit(input: {
  userId: string
  userEmail?: string | null
  youtubeChannelId?: string | null
  rawStreamKey?: string | null
  planId?: PlanId
  minutes: number
  bitrateMbps?: number
  store: ChannelQuotaStore
  env?: QuotaEnv
  now?: Date
  fetchImpl?: typeof fetch
}): Promise<RecordStreamUsageResult> {
  const env = input.env ?? process.env
  const now = input.now ?? new Date()
  const fetchImpl = input.fetchImpl ?? fetch
  const planId: PlanId = input.planId ?? "free"
  const isPaidPlan = planId === "creator" || planId === "pro_studio"
  const safeMinutes = Number.isFinite(input.minutes) && input.minutes > 0 ? input.minutes : 0
  const estimatedGbAdded = estimateOutboundTransferGb(safeMinutes, input.bitrateMbps)
  const monthKey = getCurrentMonthKey(now)
  const transferCapGb = resolveLightsailTransferCapGb(env)

  const userKey = `user:${input.userId}`
  const destinationKeys = buildChannelQuotaKeys({
    youtubeChannelId: input.youtubeChannelId,
    rawStreamKey: input.rawStreamKey,
  })
  const quotaKeys = [userKey, ...destinationKeys]

  const updatedRecords: ChannelQuotaUsageRecord[] = []
  for (const key of quotaKeys) {
    const record = await input.store.upsertUsageIncrement({
      quotaKey: key,
      keyType: inferQuotaKeyType(key),
      freeMinutesDelta: isPaidPlan ? 0 : safeMinutes,
      paidMinutesDelta: isPaidPlan ? safeMinutes : 0,
      estimatedGbDelta: estimatedGbAdded,
      userId: input.userId,
      now,
    })
    updatedRecords.push(record)
  }

  const transferRecord = await input.store.incrementMonthlyTransfer(
    monthKey,
    estimatedGbAdded,
    now,
  )

  const transferAlert = await maybeSendOperatorTransferAlert({
    monthKey,
    estimatedGbUsed: transferRecord.estimatedGbUsed,
    capGb: transferCapGb,
    store: input.store,
    env,
    now,
    fetchImpl,
  })

  if (!isPaidPlan) {
    const freeLimit = resolveFreeStreamMinutesLimit(env)
    const maxFreeUsed = updatedRecords.reduce(
      (max, rec) => Math.max(max, rec.freeMinutesUsed),
      0,
    )
    const remainingMinutes = Math.max(0, freeLimit - maxFreeUsed)
    if (remainingMinutes <= 0) {
      const exhaustedKeys = updatedRecords
        .filter((rec) => rec.freeMinutesUsed >= freeLimit)
        .map((rec) => rec.quotaKey)
      const alertResult = await sendQuotaExhaustedEmail({
        to: input.userEmail,
        userId: input.userId,
        reason: "FREE_QUOTA_EXHAUSTED",
        remainingMinutes: 0,
        exhaustedKeys,
        store: input.store,
        env,
        now,
        fetchImpl,
      })

      return {
        shouldStopStream: true,
        reason: "FREE_QUOTA_EXHAUSTED",
        remainingMinutes: 0,
        limitMinutes: freeLimit,
        usedMinutes: maxFreeUsed,
        estimatedGbAdded,
        transferUsedGb: transferRecord.estimatedGbUsed,
        transferCapGb,
        emailNotified: alertResult.sent,
        operatorAlertTriggered: transferAlert.triggered,
        quotaKeys,
      }
    }

    return {
      shouldStopStream: false,
      remainingMinutes,
      limitMinutes: freeLimit,
      usedMinutes: maxFreeUsed,
      estimatedGbAdded,
      transferUsedGb: transferRecord.estimatedGbUsed,
      transferCapGb,
      emailNotified: false,
      operatorAlertTriggered: transferAlert.triggered,
      quotaKeys,
    }
  }

  const paidLimit = resolvePaidMonthlyMinutesLimit(planId, env)
  const maxPaidUsed = updatedRecords.reduce(
    (max, rec) => Math.max(max, rec.paidMinutesUsed),
    0,
  )
  const remainingMinutes = Math.max(0, paidLimit - maxPaidUsed)
  if (remainingMinutes <= 0) {
    return {
      shouldStopStream: true,
      reason: "PAID_QUOTA_EXHAUSTED",
      remainingMinutes: 0,
      limitMinutes: paidLimit,
      usedMinutes: maxPaidUsed,
      estimatedGbAdded,
      transferUsedGb: transferRecord.estimatedGbUsed,
      transferCapGb,
      emailNotified: false,
      operatorAlertTriggered: transferAlert.triggered,
      quotaKeys,
    }
  }

  return {
    shouldStopStream: false,
    remainingMinutes,
    limitMinutes: paidLimit,
    usedMinutes: maxPaidUsed,
    estimatedGbAdded,
    transferUsedGb: transferRecord.estimatedGbUsed,
    transferCapGb,
    emailNotified: false,
    operatorAlertTriggered: transferAlert.triggered,
    quotaKeys,
  }
}

export async function getChannelQuotaStatus(input: {
  userId: string
  youtubeChannelId?: string | null
  rawStreamKey?: string | null
  planId?: PlanId
  store: ChannelQuotaStore
  env?: QuotaEnv
  now?: Date
}) {
  const env = input.env ?? process.env
  const now = input.now ?? new Date()
  const planId: PlanId = input.planId ?? "free"
  const isPaidPlan = planId === "creator" || planId === "pro_studio"
  const monthKey = getCurrentMonthKey(now)
  const transferCapGb = resolveLightsailTransferCapGb(env)

  const userKey = `user:${input.userId}`
  const destinationKeys = buildChannelQuotaKeys({
    youtubeChannelId: input.youtubeChannelId,
    rawStreamKey: input.rawStreamKey,
  })
  const quotaKeys = [userKey, ...destinationKeys]

  const [usageRecords, transferRecord] = input.store.storageReady
    ? await Promise.all([
        input.store.findUsageByKeys(quotaKeys),
        input.store.findMonthlyTransfer(monthKey),
      ])
    : [[], null]

  const limitMinutes = isPaidPlan
    ? resolvePaidMonthlyMinutesLimit(planId, env)
    : resolveFreeStreamMinutesLimit(env)

  const usedMinutes = usageRecords.reduce(
    (max, rec) => Math.max(max, isPaidPlan ? rec.paidMinutesUsed : rec.freeMinutesUsed),
    0,
  )
  const remainingMinutes = Math.max(0, limitMinutes - usedMinutes)
  const transferUsedGb = transferRecord?.estimatedGbUsed ?? 0

  return {
    planId,
    isFreeTier: !isPaidPlan,
    limitMinutes,
    usedMinutes,
    remainingMinutes,
    upgradeRequired: !isPaidPlan && (remainingMinutes <= 0 || transferUsedGb >= transferCapGb),
    transfer: {
      monthKey,
      estimatedGbUsed: Number(transferUsedGb.toFixed(2)),
      capGb: transferCapGb,
      percentUsed: transferCapGb > 0 ? Number(((transferUsedGb / transferCapGb) * 100).toFixed(1)) : 0,
    },
    channels: usageRecords.map((rec) => ({
      quotaKey: redactKeyLabel(rec.quotaKey),
      keyType: rec.keyType,
      freeMinutesUsed: rec.freeMinutesUsed,
      paidMinutesUsed: rec.paidMinutesUsed,
      estimatedGbUsed: Number(rec.estimatedGbUsed.toFixed(2)),
      lastStreamedAt: rec.lastStreamedAt?.toISOString() ?? null,
    })),
  }
}
