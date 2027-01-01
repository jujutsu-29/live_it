import { z } from "zod"
import { canRemoveBranding, normalizePlanId, type PlanId } from "./plans"

export interface SharePageRecord {
  id: string
  userId: string
  slug: string
  title: string
  description: string | null
  scheduledAt: Date
  durationMinutes: number
  isPublished: boolean
  hideBranding: boolean
  streamUrl: string | null
  viewCount: number
  reminderCount?: number
  createdAt: Date
  updatedAt: Date
}

export interface StreamReminderRecord {
  id: string
  sharePageId: string
  email: string
  notifiedAt: Date | null
  createdAt: Date
}

export interface SharePageDTO {
  id: string
  slug: string
  title: string
  description: string
  scheduledAt: string
  durationMinutes: number
  isPublished: boolean
  hideBranding: boolean
  streamUrl: string | null
  viewCount: number
  reminderCount: number
  watchPath: string
  icsPath: string
  createdAt: string
  updatedAt: string
}

export interface SharePageDelegate {
  findMany(args: {
    where: { userId?: string; isPublished?: boolean }
    orderBy?: { updatedAt?: "desc" | "asc"; scheduledAt?: "desc" | "asc" }
  }): Promise<SharePageRecord[]>
  findUnique(args: {
    where: { id?: string; slug?: string }
  }): Promise<SharePageRecord | null>
  findFirst(args: {
    where: { id?: string; slug?: string; userId?: string; isPublished?: boolean }
  }): Promise<SharePageRecord | null>
  create(args: {
    data: {
      userId: string
      slug: string
      title: string
      description: string | null
      scheduledAt: Date
      durationMinutes: number
      isPublished: boolean
      hideBranding: boolean
      streamUrl: string | null
    }
  }): Promise<SharePageRecord>
  update(args: {
    where: { id: string }
    data: {
      slug?: string
      title?: string
      description?: string | null
      scheduledAt?: Date
      durationMinutes?: number
      isPublished?: boolean
      hideBranding?: boolean
      streamUrl?: string | null
      viewCount?: { increment: number } | number
    }
  }): Promise<SharePageRecord>
  deleteMany(args: {
    where: { id: string; userId: string }
  }): Promise<{ count: number }>
}

export interface StreamReminderDelegate {
  findFirst(args: {
    where: { sharePageId: string; email: string }
  }): Promise<StreamReminderRecord | null>
  create(args: {
    data: { sharePageId: string; email: string }
  }): Promise<StreamReminderRecord>
  count(args: {
    where: { sharePageId: string }
  }): Promise<number>
}

export interface GrowthUserPlanDelegate {
  findUnique(args: {
    where: { id: string }
    select: { id: true; planId?: true }
  }): Promise<{ id: string; planId?: string | null } | null>
}

export function getSharePageDelegate(client: unknown): SharePageDelegate | null {
  const c = client as { sharePage?: SharePageDelegate } | null | undefined
  return c?.sharePage ?? null
}

export function getStreamReminderDelegate(client: unknown): StreamReminderDelegate | null {
  const c = client as { streamReminder?: StreamReminderDelegate } | null | undefined
  return c?.streamReminder ?? null
}

export function getGrowthUserPlanDelegate(client: unknown): GrowthUserPlanDelegate | null {
  const c = client as { user?: GrowthUserPlanDelegate } | null | undefined
  return c?.user ?? null
}

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value)
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

export function isValidEmail(raw: string): boolean {
  const normalized = normalizeEmail(raw)
  if (!normalized || normalized.length > 254) return false
  return EMAIL_PATTERN.test(normalized)
}

export function isSafeStreamUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === "https:"
  } catch {
    return false
  }
}

export const createSharePageSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters.")
    .max(120, "Title must be 120 characters or fewer."),
  slug: z
    .string()
    .trim()
    .transform(normalizeSlug)
    .refine(isValidSlug, "Slug must be 3-64 lowercase letters, numbers, or hyphens."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer.")
    .optional()
    .default(""),
  scheduledAt: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), "Provide a valid start date and time."),
  durationMinutes: z.coerce.number().int().min(15).max(1440).optional().default(60),
  isPublished: z.boolean().optional().default(true),
  hideBranding: z.boolean().optional().default(false),
  streamUrl: z
    .string()
    .trim()
    .max(500, "Stream URL is too long.")
    .refine(isSafeStreamUrl, "Stream URL must use https://")
    .optional()
    .default(""),
})

export const createReminderSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254, "Email address is too long.")
    .transform(normalizeEmail)
    .refine(isValidEmail, "Please enter a valid email address."),
})

export function shouldShowBranding(page: { hideBranding: boolean }, ownerPlanId: unknown): boolean {
  const planId: PlanId = normalizePlanId(ownerPlanId)
  if (!canRemoveBranding(planId)) {
    return true
  }
  return !page.hideBranding
}

export function serializeSharePage(
  record: SharePageRecord,
  reminderCount = record.reminderCount ?? 0,
): SharePageDTO {
  return {
    id: record.id,
    slug: record.slug,
    title: record.title,
    description: record.description ?? "",
    scheduledAt: record.scheduledAt.toISOString(),
    durationMinutes: record.durationMinutes,
    isPublished: record.isPublished,
    hideBranding: record.hideBranding,
    streamUrl: record.streamUrl,
    viewCount: record.viewCount,
    reminderCount,
    watchPath: `/watch/${record.slug}`,
    icsPath: `/api/share-pages/${record.slug}/ics`,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}

export function dedupeReminderEmails(existingEmails: Iterable<string>, candidate: string): {
  valid: boolean
  duplicate: boolean
  email: string
  error?: string
} {
  const normalized = normalizeEmail(candidate)
  if (!isValidEmail(normalized)) {
    return {
      valid: false,
      duplicate: false,
      email: normalized,
      error: "Please enter a valid email address.",
    }
  }

  for (const entry of existingEmails) {
    if (normalizeEmail(entry) === normalized) {
      return { valid: true, duplicate: true, email: normalized }
    }
  }

  return { valid: true, duplicate: false, email: normalized }
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;")
}

function formatIcsUtc(date: Date): string {
  const iso = date.toISOString() // YYYY-MM-DDTHH:mm:ss.sssZ
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")
}

export interface IcsEventInput {
  slug: string
  title: string
  description?: string | null
  scheduledAt: Date | string
  durationMinutes?: number
  watchUrl?: string
  now?: Date
}

export function generateReminderIcs(input: IcsEventInput): string {
  const start = input.scheduledAt instanceof Date ? input.scheduledAt : new Date(input.scheduledAt)
  if (Number.isNaN(start.getTime())) {
    throw new Error("Invalid scheduledAt date for ICS generation")
  }
  const durationMinutes = Math.max(15, Math.min(1440, input.durationMinutes ?? 60))
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000)
  const dtStamp = formatIcsUtc(input.now ?? new Date())
  const uid = `${input.slug}@permarelay.app`
  const descriptionParts = [input.description?.trim() ?? ""]
  if (input.watchUrl) {
    descriptionParts.push(`Watch live: ${input.watchUrl}`)
  }
  const description = descriptionParts.filter(Boolean).join("\n\n") || "Live broadcast on PermaRelay"

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PermaRelay//Creator Growth Toolkit//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(uid)}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    ...(input.watchUrl ? [`URL:${escapeIcsText(input.watchUrl)}`] : []),
    "STATUS:CONFIRMED",
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`${input.title} starts in 15 minutes`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ]

  return `${lines.join("\r\n")}\r\n`
}
