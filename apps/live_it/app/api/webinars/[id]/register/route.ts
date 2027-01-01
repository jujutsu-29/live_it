import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import {
  getPrivateWebinarDelegate,
  getWebinarRegistrationDelegate,
} from "@/lib/webinars/types";
import {
  createInviteTokenHash,
  formatInTimezone,
  isValidEmail,
  issueWebinarAccessToken,
  normalizeEmail,
  serializeRegistration,
} from "@/lib/webinars/service";
import {
  buildPrivateInviteUrl,
  sendWebinarInviteEmail,
} from "@/lib/webinars/email";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  email: z
    .string()
    .trim()
    .max(254)
    .transform(normalizeEmail)
    .refine(isValidEmail, "Provide a valid email address."),
  name: z.string().trim().max(120).optional().default(""),
  remindersEnabled: z.boolean().optional(),
  sessionFingerprint: z.string().trim().min(8).max(256).optional(),
});

const patchRegistrationSchema = z.object({
  registrationId: z.string().trim().min(1),
  action: z.enum(["revoke", "reissue_link"]),
});

function getRequestOrigin(req: Request): string {
  const forwardedHost = req.headers.get("x-forwarded-host");
  if (forwardedHost) {
    const forwardedProto =
      req.headers.get("x-forwarded-proto") ||
      (forwardedHost.startsWith("localhost") || forwardedHost.startsWith("127.0.0.1")
        ? "http"
        : "https");
    return `${forwardedProto}://${forwardedHost}`;
  }
  try {
    return new URL(req.url).origin;
  } catch {
    return process.env.NEXT_PUBLIC_SITE_URL || "https://permarelay.co.in";
  }
}

function getSigningSecret(): string {
  return (
    process.env.WEBINAR_TOKEN_SECRET ??
    process.env.AUTH_SECRET ??
    process.env.NEXTAUTH_SECRET ??
    ""
  );
}

export async function GET(
  _req: Request,
  context: { params: { id: string } },
) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  if (!webinars || !registrations) {
    return NextResponse.json({ registrations: [], storageReady: false });
  }

  try {
    const webinar = await webinars.findFirst({
      where: { id: context.params.id, organizerId: userId },
    });
    if (!webinar) {
      return NextResponse.json({ error: "Private webinar not found." }, { status: 404 });
    }

    const rows = await registrations.findMany({
      where: { webinarId: webinar.id },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      webinarId: webinar.id,
      timezone: webinar.timezone,
      registrations: rows.map(serializeRegistration),
      storageReady: true,
    });
  } catch {
    return NextResponse.json({ error: "Unable to load registrations." }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: { id: string } },
) {
  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  if (!webinars || !registrations) {
    return NextResponse.json(
      { error: "Private webinar registration storage is not yet initialized." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid registration request." },
      { status: 400 },
    );
  }

  try {
    const webinar = await webinars.findUnique({ where: { id: context.params.id } });
    if (!webinar || webinar.visibility !== "invite_only") {
      return NextResponse.json({ error: "Private webinar not found." }, { status: 404 });
    }

    if (webinar.status === "canceled") {
      return NextResponse.json(
        { error: "Registration is closed because this webinar was canceled." },
        { status: 409 },
      );
    }

    const now = new Date();
    if (webinar.inviteExpiresAt.getTime() <= now.getTime()) {
      return NextResponse.json(
        { error: "Registration invite window has expired." },
        { status: 410 },
      );
    }

    const existing = await registrations.findFirst({
      where: { webinarId: webinar.id, email: parsed.data.email },
    });
    if (existing) {
      return NextResponse.json(
        {
          error:
            existing.status === "revoked"
              ? "This email has been revoked from this webinar."
              : "This email is already registered for this webinar.",
        },
        { status: 409 },
      );
    }

    const rawInviteSecret = crypto.randomBytes(24).toString("base64url");
    const inviteTokenHash = createInviteTokenHash(rawInviteSecret);
    const sessionFingerprint =
      parsed.data.sessionFingerprint ?? crypto.randomBytes(16).toString("hex");

    const created = await registrations.create({
      data: {
        webinarId: webinar.id,
        email: parsed.data.email,
        name: parsed.data.name || null,
        status: "registered",
        remindersEnabled: parsed.data.remindersEnabled ?? webinar.remindersEnabledDefault,
        inviteTokenHash,
        activeTokenFingerprint: null,
        boundSessionFingerprint: sessionFingerprint,
        inviteExpiresAt: webinar.inviteExpiresAt,
      },
    });

    const signingSecret = getSigningSecret();
    let accessToken: string | null = null;
    let inviteUrl: string | null = null;
    if (signingSecret.length >= 16) {
      const issued = issueWebinarAccessToken({
        webinarId: webinar.id,
        registrationId: created.id,
        email: created.email,
        sessionFingerprint,
        expiresAt: created.inviteExpiresAt,
        secret: signingSecret,
        now,
      });
      accessToken = issued.token;
      inviteUrl = buildPrivateInviteUrl({
        origin: getRequestOrigin(req),
        webinarSlug: webinar.slug,
        accessToken: issued.token,
      });
      await registrations.update({
        where: { id: created.id },
        data: { activeTokenFingerprint: issued.tokenFingerprint },
      });
    }

    const emailDelivery = await sendWebinarInviteEmail({
      to: created.email,
      attendeeName: created.name,
      webinarTitle: webinar.title,
      formattedScheduledAt: formatInTimezone(webinar.scheduledAt, webinar.timezone),
      timezone: webinar.timezone,
      durationMinutes: webinar.durationMinutes,
      inviteUrl,
      playbackUrl: webinar.privatePlaybackUrl,
    });

    return NextResponse.json(
      {
        registration: serializeRegistration(created),
        timezone: webinar.timezone,
        accessToken,
        inviteUrl,
        emailDelivery,
      },
      { status: 201 },
    );
  } catch {
    return NextResponse.json({ error: "Unable to register attendee." }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: { id: string } },
) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  if (!webinars || !registrations) {
    return NextResponse.json(
      { error: "Private webinar registration storage is not yet initialized." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = patchRegistrationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid registration action." },
      { status: 400 },
    );
  }

  try {
    const webinar = await webinars.findFirst({
      where: { id: context.params.id, organizerId: userId },
    });
    if (!webinar) {
      return NextResponse.json({ error: "Private webinar not found." }, { status: 404 });
    }

    const existing = await registrations.findFirst({
      where: { id: parsed.data.registrationId, webinarId: webinar.id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Registration not found." }, { status: 404 });
    }

    if (parsed.data.action === "reissue_link") {
      if (existing.status === "revoked") {
        return NextResponse.json(
          { error: "Cannot issue an invite link for a revoked attendee." },
          { status: 409 },
        );
      }
      const signingSecret = getSigningSecret();
      if (signingSecret.length < 16) {
        return NextResponse.json(
          { error: "Invite token signing secret is not configured on the server." },
          { status: 503 },
        );
      }
      const sessionFingerprint =
        existing.boundSessionFingerprint ?? crypto.randomBytes(16).toString("hex");
      const issued = issueWebinarAccessToken({
        webinarId: webinar.id,
        registrationId: existing.id,
        email: existing.email,
        sessionFingerprint,
        expiresAt: existing.inviteExpiresAt,
        secret: signingSecret,
      });
      const updated = await registrations.update({
        where: { id: existing.id },
        data: {
          activeTokenFingerprint: issued.tokenFingerprint,
          boundSessionFingerprint: sessionFingerprint,
        },
      });
      const inviteUrl = buildPrivateInviteUrl({
        origin: getRequestOrigin(req),
        webinarSlug: webinar.slug,
        accessToken: issued.token,
      });
      return NextResponse.json({
        registration: serializeRegistration(updated),
        inviteUrl,
      });
    }

    const updated = await registrations.update({
      where: { id: existing.id },
      data: {
        status: "revoked",
        revokedAt: new Date(),
        activeTokenFingerprint: null,
      },
    });

    return NextResponse.json({ registration: serializeRegistration(updated) });
  } catch {
    return NextResponse.json({ error: "Unable to revoke attendee." }, { status: 500 });
  }
}
