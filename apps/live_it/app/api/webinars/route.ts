import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import {
  DEFAULT_ATTENDANCE_RETENTION_DAYS,
  MAX_ATTENDANCE_RETENTION_DAYS,
  MIN_ATTENDANCE_RETENTION_DAYS,
  getPrivateWebinarDelegate,
  getWebinarAttendanceDelegate,
  getWebinarRegistrationDelegate,
} from "@/lib/webinars/types";
import {
  assertPrivateWebinarDestinationSafe,
  clampRetentionDays,
  generateCancellationNotice,
  isValidIanaTimezone,
  isValidSlug,
  normalizeSlug,
  serializePrivateWebinar,
} from "@/lib/webinars/service";
import {
  isValidPrivatePlaybackUrl,
  sendWebinarCancellationEmail,
} from "@/lib/webinars/email";

export const dynamic = "force-dynamic";

const createWebinarSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(140),
  slug: z
    .string()
    .trim()
    .transform(normalizeSlug)
    .refine(isValidSlug, "Slug must be 3-64 lowercase letters, numbers, or hyphens."),
  description: z.string().trim().max(1000).optional().default(""),
  scheduledAt: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Provide a valid start date and time."),
  durationMinutes: z.coerce.number().int().min(15).max(1440).optional().default(60),
  timezone: z
    .string()
    .trim()
    .refine(isValidIanaTimezone, "Provide a valid IANA timezone (e.g., America/New_York).")
    .optional()
    .default("UTC"),
  inviteExpiresAt: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Provide a valid invite expiration date.")
    .optional(),
  remindersEnabledDefault: z.boolean().optional().default(true),
  retentionDays: z.coerce
    .number()
    .int()
    .min(MIN_ATTENDANCE_RETENTION_DAYS)
    .max(MAX_ATTENDANCE_RETENTION_DAYS)
    .optional()
    .default(DEFAULT_ATTENDANCE_RETENTION_DAYS),
  privatePlaybackUrl: z
    .string()
    .trim()
    .min(1, "Provide a private HTTPS playback URL where attendees will watch.")
    .max(500)
    .refine(
      isValidPrivatePlaybackUrl,
      "Private playback URL must be a valid https:// link.",
    ),
  destinations: z.array(z.string().trim()).optional().default([]),
});

const patchWebinarSchema = z.object({
  id: z.string().trim().min(1),
  action: z.enum(["cancel", "update_retention"]),
  reason: z.string().trim().max(500).optional(),
  retentionDays: z.coerce
    .number()
    .int()
    .min(MIN_ATTENDANCE_RETENTION_DAYS)
    .max(MAX_ATTENDANCE_RETENTION_DAYS)
    .optional(),
});

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  const attendance = getWebinarAttendanceDelegate(db);

  if (!webinars) {
    return NextResponse.json({
      webinars: [],
      storageReady: false,
      defaultRetentionDays: DEFAULT_ATTENDANCE_RETENTION_DAYS,
    });
  }

  try {
    const rows = await webinars.findMany({
      where: { organizerId: userId },
      orderBy: { scheduledAt: "asc" },
    });

    const serialized = await Promise.all(
      rows.map(async (row) => {
        const [registrationCount, revokedCount, attendanceCount] = await Promise.all([
          registrations ? registrations.count({ where: { webinarId: row.id } }).catch(() => 0) : 0,
          registrations
            ? registrations.count({ where: { webinarId: row.id, status: "revoked" } }).catch(() => 0)
            : 0,
          attendance ? attendance.count({ where: { webinarId: row.id } }).catch(() => 0) : 0,
        ]);

        return serializePrivateWebinar(row, {
          registrationCount,
          revokedCount,
          attendanceCount,
        });
      }),
    );

    return NextResponse.json({
      webinars: serialized,
      storageReady: true,
      defaultRetentionDays: DEFAULT_ATTENDANCE_RETENTION_DAYS,
    });
  } catch {
    return NextResponse.json(
      { error: "Private webinars are temporarily unavailable." },
      { status: 503 },
    );
  }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  if (!webinars) {
    return NextResponse.json(
      { error: "Private webinars storage is not yet migrated in this environment." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createWebinarSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid webinar details." },
      { status: 400 },
    );
  }

  const destinationChecks = [...parsed.data.destinations];
  if (parsed.data.privatePlaybackUrl) {
    destinationChecks.push(parsed.data.privatePlaybackUrl);
  }

  try {
    assertPrivateWebinarDestinationSafe(destinationChecks, { visibility: "invite_only" });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Destination is not allowed for private webinars.",
        code: "PUBLIC_DESTINATION_BLOCKED",
      },
      { status: 400 },
    );
  }

  const scheduledDate = new Date(parsed.data.scheduledAt);
  const defaultExpiry = new Date(
    scheduledDate.getTime() + (parsed.data.durationMinutes + 120) * 60 * 1000,
  );
  const inviteExpiresAt = parsed.data.inviteExpiresAt
    ? new Date(parsed.data.inviteExpiresAt)
    : defaultExpiry;

  try {
    const existing = await webinars.findUnique({ where: { slug: parsed.data.slug } });
    if (existing) {
      return NextResponse.json(
        { error: "That webinar slug is already in use. Choose another slug." },
        { status: 409 },
      );
    }

    const created = await webinars.create({
      data: {
        organizerId: userId,
        slug: parsed.data.slug,
        title: parsed.data.title,
        description: parsed.data.description || null,
        visibility: "invite_only",
        status: "scheduled",
        scheduledAt: scheduledDate,
        durationMinutes: parsed.data.durationMinutes,
        timezone: parsed.data.timezone,
        inviteExpiresAt,
        remindersEnabledDefault: parsed.data.remindersEnabledDefault,
        retentionDays: clampRetentionDays(parsed.data.retentionDays),
        privatePlaybackUrl: parsed.data.privatePlaybackUrl || null,
      },
    });

    return NextResponse.json({ webinar: serializePrivateWebinar(created) }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to create private webinar." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  if (!webinars) {
    return NextResponse.json(
      { error: "Private webinars storage is not yet migrated in this environment." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = patchWebinarSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
      { status: 400 },
    );
  }

  try {
    const existing = await webinars.findFirst({
      where: { id: parsed.data.id, organizerId: userId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Private webinar not found." }, { status: 404 });
    }

    if (parsed.data.action === "update_retention") {
      const updated = await webinars.update({
        where: { id: existing.id },
        data: { retentionDays: clampRetentionDays(parsed.data.retentionDays) },
      });
      return NextResponse.json({ webinar: serializePrivateWebinar(updated) });
    }

    const now = new Date();
    const reason = parsed.data.reason?.trim() || "Canceled by organizer.";
    const updated = await webinars.update({
      where: { id: existing.id },
      data: {
        status: "canceled",
        canceledAt: now,
        cancellationReason: reason,
      },
    });

    const regRows = registrations
      ? await registrations.findMany({ where: { webinarId: existing.id } }).catch(() => [])
      : [];

    const cancellationNotice = generateCancellationNotice({
      webinar: updated,
      registrations: regRows,
      reason,
      now,
    });

    const emailDelivery = await sendWebinarCancellationEmail({
      notice: cancellationNotice,
    });

    return NextResponse.json({
      webinar: serializePrivateWebinar(updated, {
        registrationCount: regRows.length,
        revokedCount: regRows.filter((r) => r.status === "revoked").length,
      }),
      cancellationNotice,
      emailDelivery,
    });
  } catch {
    return NextResponse.json({ error: "Unable to update private webinar." }, { status: 500 });
  }
}
