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
  isValidEmail,
  issueWebinarAccessToken,
  normalizeEmail,
  serializeRegistration,
} from "@/lib/webinars/service";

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

const revokeSchema = z.object({
  registrationId: z.string().trim().min(1),
  action: z.enum(["revoke"]),
});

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
      await registrations.update({
        where: { id: created.id },
        data: { activeTokenFingerprint: issued.tokenFingerprint },
      });
    }

    return NextResponse.json(
      {
        registration: serializeRegistration(created),
        timezone: webinar.timezone,
        accessToken,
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
  const parsed = revokeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid revocation request." },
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
