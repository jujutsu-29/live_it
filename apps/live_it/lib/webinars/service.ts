import crypto from "node:crypto";
import type {
  CancellationNotice,
  PlaybackAuthorizationInput,
  PlaybackAuthorizationResult,
  PrivateWebinarDTO,
  PrivateWebinarRecord,
  PurgeExpiredResult,
  SignedWebinarAccessToken,
  WebinarAccessTokenPayload,
  WebinarAttendanceDTO,
  WebinarAttendanceDelegate,
  WebinarAttendanceRecord,
  WebinarAttendanceReport,
  WebinarRegistrationDTO,
  WebinarRegistrationRecord,
} from "./types";

const DEFAULT_RETENTION_DAYS = 90;
const MIN_RETENTION_DAYS = 1;
const MAX_RETENTION_DAYS = 3650;
const FORMULA_INJECTION_PREFIX = /^[=+\-@\t\r]/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/;

const PUBLIC_DESTINATION_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "YouTube public feed", pattern: /(?:youtube\.com|youtu\.be|a\.rtmp\.youtube\.com|rtmps?:\/\/.*youtube)/i },
  { label: "Twitch public feed", pattern: /(?:twitch\.tv|live\.twitch\.tv|rtmps?:\/\/.*twitch)/i },
  { label: "Facebook public feed", pattern: /(?:facebook\.com|fb\.watch|live-api-s\.facebook\.com|rtmps?:\/\/.*facebook)/i },
  { label: "Kick public feed", pattern: /(?:kick\.com|fa723fc1b171\.global-contribute\.live-video\.net)/i },
  { label: "LinkedIn public feed", pattern: /(?:linkedin\.com|rtmps?:\/\/.*linkedin)/i },
  { label: "X / Twitter public feed", pattern: /(?:twitter\.com|x\.com|pscp\.tv|periscope\.tv)/i },
  { label: "Instagram public feed", pattern: /(?:instagram\.com|edgetee-upload\.instagram)/i },
  { label: "TikTok public feed", pattern: /(?:tiktok\.com|push-rtmp.*tiktok)/i },
  { label: "Rumble public feed", pattern: /(?:rumble\.com)/i },
  { label: "DLive public feed", pattern: /(?:dlive\.tv)/i },
  { label: "Unsecured RTMP ingest destination", pattern: /^rtmps?:\/\//i },
];

export const ATTENDANCE_CSV_HEADERS = [
  "webinar_id",
  "webinar_title",
  "visibility",
  "registration_id",
  "attendee_name",
  "attendee_email",
  "joined_at",
  "left_at",
  "duration_minutes",
  "timezone",
  "retention_days",
  "retention_cutoff_at",
] as const;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  const normalized = normalizeEmail(raw);
  return Boolean(normalized && normalized.length <= 254 && EMAIL_PATTERN.test(normalized));
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

export function isValidIanaTimezone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function formatInTimezone(date: Date | string, timeZone: string): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid date passed to formatInTimezone");
  }
  const safeTz = isValidIanaTimezone(timeZone) ? timeZone : "UTC";
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(d);
  return `${formatted} (${safeTz})`;
}

export function clampRetentionDays(days?: number): number {
  if (typeof days !== "number" || !Number.isFinite(days)) {
    return DEFAULT_RETENTION_DAYS;
  }
  return Math.max(MIN_RETENTION_DAYS, Math.min(MAX_RETENTION_DAYS, Math.round(days)));
}

/**
 * Guard ensuring private invite-only webinars can never be routed to public
 * broadcasts or public RTMP/social destinations (YouTube, Twitch, Facebook, etc.).
 */
export function assertPrivateWebinarDestinationSafe(
  destinations: ReadonlyArray<string>,
  options?: { visibility?: string },
): void {
  if (options?.visibility && options.visibility !== "invite_only") {
    throw new Error(
      `Private webinar guard violation: expected visibility "invite_only", received "${options.visibility}".`,
    );
  }

  for (const raw of destinations) {
    const candidate = raw.trim();
    if (!candidate) continue;

    for (const rule of PUBLIC_DESTINATION_PATTERNS) {
      if (rule.pattern.test(candidate)) {
        throw new Error(
          `Private webinar cannot stream to public destination (${rule.label}). Remove public RTMP/social outputs before going live.`,
        );
      }
    }

    if (/\bpublic\b/i.test(candidate) && !candidate.startsWith("https://")) {
      throw new Error(
        `Private webinar cannot use a public broadcast destination ("${candidate}").`,
      );
    }

    if (candidate.includes("://")) {
      let parsed: URL;
      try {
        parsed = new URL(candidate);
      } catch {
        throw new Error(`Invalid private webinar destination URL: "${candidate}".`);
      }
      if (parsed.protocol !== "https:") {
        throw new Error(
          `Private webinar playback destination must use https:// (received ${parsed.protocol}).`,
        );
      }
    }
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(encodedPayload, "utf8").digest("base64url");
}

export function createInviteTokenHash(rawInviteSecret: string): string {
  return sha256Hex(rawInviteSecret);
}

export function issueWebinarAccessToken(params: {
  webinarId: string;
  registrationId: string;
  email: string;
  sessionFingerprint: string;
  expiresAt: Date;
  secret: string;
  now?: Date;
}): SignedWebinarAccessToken {
  if (!params.secret || params.secret.length < 16) {
    throw new Error("Webinar signing secret must be at least 16 characters.");
  }
  const now = params.now ?? new Date();
  const payload: WebinarAccessTokenPayload = {
    webinarId: params.webinarId,
    registrationId: params.registrationId,
    email: normalizeEmail(params.email),
    sessionFingerprint: params.sessionFingerprint.trim(),
    issuedAt: now.getTime(),
    expiresAt: params.expiresAt.getTime(),
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encodedPayload, params.secret);
  const token = `${encodedPayload}.${signature}`;
  const tokenFingerprint = sha256Hex(token);

  return { token, tokenFingerprint, payload };
}

export function verifyWebinarAccessTokenSignature(
  token: string,
  secret: string,
): { valid: true; payload: WebinarAccessTokenPayload } | { valid: false; reason: string } {
  if (!token || typeof token !== "string") {
    return { valid: false, reason: "Missing access token." };
  }
  const parts = token.split(".");
  if (parts.length !== 2) {
    return { valid: false, reason: "Malformed access token." };
  }
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return { valid: false, reason: "Malformed access token segments." };
  }

  const expectedSig = signPayload(encodedPayload, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Invalid access token signature." };
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as WebinarAccessTokenPayload;
    if (
      !parsed ||
      typeof parsed.webinarId !== "string" ||
      typeof parsed.registrationId !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.sessionFingerprint !== "string" ||
      typeof parsed.issuedAt !== "number" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return { valid: false, reason: "Invalid access token claims." };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: "Unable to parse access token payload." };
  }
}

/**
 * Validates playback authorization for an invite-only private webinar.
 * Enforces visibility isolation, canceled status, HMAC signature, expiry,
 * attendee revocation, registrant match, session binding, and single active
 * token fingerprint to reject unauthorized link sharing.
 */
export function authorizeWebinarPlayback(
  input: PlaybackAuthorizationInput,
): PlaybackAuthorizationResult {
  const now = input.now ?? new Date();
  const { webinar, registration, token, sessionFingerprint, secret } = input;

  if (!webinar) {
    return { allowed: false, code: "WEBINAR_NOT_FOUND", reason: "Private webinar not found." };
  }

  if (webinar.visibility !== "invite_only") {
    return {
      allowed: false,
      code: "INVALID_VISIBILITY",
      reason: "Webinar is not configured as invite-only.",
    };
  }

  if (webinar.status === "canceled") {
    return {
      allowed: false,
      code: "WEBINAR_CANCELED",
      reason: webinar.cancellationReason
        ? `This webinar was canceled: ${webinar.cancellationReason}`
        : "This webinar has been canceled by the organizer.",
    };
  }

  const verification = verifyWebinarAccessTokenSignature(token, secret);
  if (!verification.valid) {
    return { allowed: false, code: "INVALID_TOKEN", reason: verification.reason };
  }

  const { payload } = verification;
  if (payload.webinarId !== webinar.id) {
    return {
      allowed: false,
      code: "WEBINAR_MISMATCH",
      reason: "Access token is not valid for this webinar.",
    };
  }

  if (payload.expiresAt <= now.getTime() || webinar.inviteExpiresAt.getTime() <= now.getTime()) {
    return {
      allowed: false,
      code: "INVITE_EXPIRED",
      reason: "This webinar invite link has expired.",
    };
  }

  if (!registration || registration.webinarId !== webinar.id) {
    return {
      allowed: false,
      code: "NOT_REGISTERED",
      reason: "No valid registration found for this access token.",
    };
  }

  if (
    registration.id !== payload.registrationId ||
    normalizeEmail(registration.email) !== normalizeEmail(payload.email)
  ) {
    return {
      allowed: false,
      code: "REGISTRANT_MISMATCH",
      reason: "Access token does not match the registered attendee.",
    };
  }

  if (registration.status === "revoked" || registration.revokedAt !== null) {
    return {
      allowed: false,
      code: "ATTENDEE_REVOKED",
      reason: "Access for this attendee has been revoked by the organizer.",
    };
  }

  if (registration.inviteExpiresAt.getTime() <= now.getTime()) {
    return {
      allowed: false,
      code: "INVITE_EXPIRED",
      reason: "This attendee's invitation has expired.",
    };
  }

  const incomingSession = sessionFingerprint.trim();
  if (!incomingSession || incomingSession !== payload.sessionFingerprint) {
    return {
      allowed: false,
      code: "LINK_SHARING_DETECTED",
      reason: "This invite link is bound to another viewer session and cannot be shared.",
    };
  }

  if (
    registration.boundSessionFingerprint &&
    registration.boundSessionFingerprint !== incomingSession
  ) {
    return {
      allowed: false,
      code: "LINK_SHARING_DETECTED",
      reason: "Access denied because this registration is already bound to a different session.",
    };
  }

  const tokenFingerprint = sha256Hex(token);
  if (
    registration.activeTokenFingerprint &&
    registration.activeTokenFingerprint !== tokenFingerprint
  ) {
    return {
      allowed: false,
      code: "LINK_SHARING_DETECTED",
      reason: "Access token fingerprint does not match the single active issued token.",
    };
  }

  return {
    allowed: true,
    webinarId: webinar.id,
    registrationId: registration.id,
    email: normalizeEmail(registration.email),
    playbackUrl: webinar.privatePlaybackUrl,
    expiresAt: new Date(payload.expiresAt).toISOString(),
  };
}

export function generateCancellationNotice(params: {
  webinar: PrivateWebinarRecord;
  registrations: ReadonlyArray<WebinarRegistrationRecord>;
  reason: string;
  now?: Date;
}): CancellationNotice {
  const { webinar, registrations } = params;
  const now = params.now ?? new Date();
  const reason = params.reason.trim() || "Organizer canceled the scheduled session.";
  const formattedOriginalStart = formatInTimezone(webinar.scheduledAt, webinar.timezone);

  const recipients = registrations
    .filter((reg) => reg.status === "registered" && reg.revokedAt === null)
    .map((reg) => ({
      registrationId: reg.id,
      email: normalizeEmail(reg.email),
      name: reg.name?.trim() || normalizeEmail(reg.email),
    }));

  const subject = `Canceled: ${webinar.title} (${formattedOriginalStart})`;
  const bodyText = [
    `Hello,`,
    ``,
    `The private invite-only webinar "${webinar.title}" scheduled for ${formattedOriginalStart} has been canceled.`,
    ``,
    `Reason: ${reason}`,
    ``,
    `Your invite link has been deactivated.`,
  ].join("\n");

  return {
    webinarId: webinar.id,
    webinarTitle: webinar.title,
    organizerId: webinar.organizerId,
    timezone: webinar.timezone,
    originalScheduledAt: webinar.scheduledAt.toISOString(),
    formattedOriginalStart,
    canceledAt: now.toISOString(),
    reason,
    subject,
    bodyText,
    icsMethod: "CANCEL",
    recipients,
  };
}

export function buildAttendanceReport(params: {
  webinar: PrivateWebinarRecord;
  registrations: ReadonlyArray<WebinarRegistrationRecord>;
  attendanceRecords: ReadonlyArray<WebinarAttendanceRecord>;
  requestedByUserId: string;
  now?: Date;
}): WebinarAttendanceReport {
  const { webinar, registrations, attendanceRecords, requestedByUserId } = params;
  if (!requestedByUserId || webinar.organizerId !== requestedByUserId) {
    throw new Error("Organizer scope mismatch: only the webinar organizer can view attendance reports.");
  }

  const now = params.now ?? new Date();
  const retentionDays = clampRetentionDays(webinar.retentionDays);
  const cutoffMs = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;

  const totalRegistered = registrations.length;
  const totalRevoked = registrations.filter((r) => r.status === "revoked").length;
  const totalAttended = attendanceRecords.length;
  const totalDuration = attendanceRecords.reduce((sum, rec) => sum + Math.max(0, rec.durationMinutes), 0);
  const averageDurationMinutes =
    totalAttended > 0 ? Math.round((totalDuration / totalAttended) * 10) / 10 : 0;

  const records: WebinarAttendanceDTO[] = attendanceRecords.map((rec) => ({
    id: rec.id,
    webinarId: rec.webinarId,
    registrationId: rec.registrationId,
    email: normalizeEmail(rec.email),
    name: rec.name?.trim() || "",
    joinedAt: rec.joinedAt.toISOString(),
    leftAt: rec.leftAt ? rec.leftAt.toISOString() : null,
    durationMinutes: Math.max(0, rec.durationMinutes),
    createdAt: rec.createdAt.toISOString(),
  }));

  return {
    webinarId: webinar.id,
    webinarTitle: webinar.title,
    organizerId: webinar.organizerId,
    visibility: "invite_only",
    timezone: webinar.timezone,
    retentionDays,
    retentionCutoffAt: new Date(cutoffMs).toISOString(),
    generatedAt: now.toISOString(),
    totalRegistered,
    totalRevoked,
    totalAttended,
    averageDurationMinutes,
    records,
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) by prefixing cells
 * that start with '=', '+', '-', '@', tab, or carriage return with a single quote.
 */
export function neutralizeFormulaCell(value: string): string {
  if (FORMULA_INJECTION_PREFIX.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Escapes a value according to RFC-4180 and neutralizes spreadsheet formulas.
 */
export function csvEscapeField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const safe = typeof value === "string" ? neutralizeFormulaCell(raw) : raw;
  const needsQuoting =
    safe.includes(",") ||
    safe.includes('"') ||
    safe.includes("\n") ||
    safe.includes("\r") ||
    safe.startsWith("'");

  if (!needsQuoting) return safe;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Exports an organizer-scoped attendance report to RFC-4180 CSV with formula-injection protection.
 */
export function exportAttendanceCsv(
  report: WebinarAttendanceReport,
  options: { requestedByUserId: string },
): string {
  if (!options?.requestedByUserId || options.requestedByUserId !== report.organizerId) {
    throw new Error("Organizer scope mismatch: cannot export another organizer's attendance CSV.");
  }

  const lines: string[] = [ATTENDANCE_CSV_HEADERS.join(",")];
  for (const rec of report.records) {
    const row = [
      report.webinarId,
      report.webinarTitle,
      report.visibility,
      rec.registrationId,
      rec.name,
      rec.email,
      rec.joinedAt,
      rec.leftAt ?? "",
      String(rec.durationMinutes),
      report.timezone,
      String(report.retentionDays),
      report.retentionCutoffAt,
    ];
    lines.push(row.map(csvEscapeField).join(","));
  }

  return `${lines.join("\r\n")}\r\n`;
}

/**
 * Filters attendance records according to the configured retention window (default 90 days).
 * Records with `joinedAt` strictly earlier than `cutoffAt` are returned in `purged`.
 */
export function purgeExpiredAttendanceRecords<T extends { joinedAt: Date }>(
  records: ReadonlyArray<T>,
  retentionDays: number = DEFAULT_RETENTION_DAYS,
  now: Date = new Date(),
): PurgeExpiredResult<T> {
  const safeDays = clampRetentionDays(retentionDays);
  const cutoffAt = new Date(now.getTime() - safeDays * 24 * 60 * 60 * 1000);

  const kept: T[] = [];
  const purged: T[] = [];

  for (const record of records) {
    if (record.joinedAt.getTime() < cutoffAt.getTime()) {
      purged.push(record);
    } else {
      kept.push(record);
    }
  }

  return { kept, purged, cutoffAt, retentionDays: safeDays };
}

/**
 * Deletes expired attendance records from persistence using a typed delegate.
 */
export async function purgeExpiredAttendanceFromDb(
  delegate: WebinarAttendanceDelegate,
  webinarId: string,
  retentionDays: number = DEFAULT_RETENTION_DAYS,
  now: Date = new Date(),
): Promise<{ deletedCount: number; cutoffAt: string; retentionDays: number }> {
  const safeDays = clampRetentionDays(retentionDays);
  const cutoffAt = new Date(now.getTime() - safeDays * 24 * 60 * 60 * 1000);

  const result = await delegate.deleteMany({
    where: {
      webinarId,
      joinedAt: { lt: cutoffAt },
    },
  });

  return {
    deletedCount: result.count,
    cutoffAt: cutoffAt.toISOString(),
    retentionDays: safeDays,
  };
}

export function serializePrivateWebinar(
  record: PrivateWebinarRecord,
  counts: { registrationCount?: number; revokedCount?: number; attendanceCount?: number } = {},
): PrivateWebinarDTO {
  return {
    id: record.id,
    organizerId: record.organizerId,
    slug: record.slug,
    title: record.title,
    description: record.description ?? "",
    visibility: "invite_only",
    status: record.status,
    scheduledAt: record.scheduledAt.toISOString(),
    formattedScheduledAt: formatInTimezone(record.scheduledAt, record.timezone),
    durationMinutes: record.durationMinutes,
    timezone: record.timezone,
    inviteExpiresAt: record.inviteExpiresAt.toISOString(),
    remindersEnabledDefault: record.remindersEnabledDefault,
    retentionDays: clampRetentionDays(record.retentionDays),
    privatePlaybackUrl: record.privatePlaybackUrl,
    canceledAt: record.canceledAt ? record.canceledAt.toISOString() : null,
    cancellationReason: record.cancellationReason,
    registrationCount: counts.registrationCount ?? 0,
    revokedCount: counts.revokedCount ?? 0,
    attendanceCount: counts.attendanceCount ?? 0,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function serializeRegistration(record: WebinarRegistrationRecord): WebinarRegistrationDTO {
  return {
    id: record.id,
    webinarId: record.webinarId,
    email: normalizeEmail(record.email),
    name: record.name ?? "",
    status: record.status,
    remindersEnabled: record.remindersEnabled,
    inviteExpiresAt: record.inviteExpiresAt.toISOString(),
    revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
