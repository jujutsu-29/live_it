import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import {
  getPrivateWebinarDelegate,
  getWebinarAttendanceDelegate,
  getWebinarRegistrationDelegate,
} from "@/lib/webinars/types";
import {
  authorizeWebinarPlayback,
  buildAttendanceReport,
  exportAttendanceCsv,
  purgeExpiredAttendanceFromDb,
} from "@/lib/webinars/service";

export const dynamic = "force-dynamic";

const checkInSchema = z.object({
  registrationId: z.string().trim().min(1),
  token: z.string().trim().min(1),
  sessionFingerprint: z.string().trim().min(8).max(256),
  durationMinutes: z.coerce.number().int().min(0).max(1440).optional().default(0),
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
  req: Request,
  context: { params: { id: string } },
) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  const attendance = getWebinarAttendanceDelegate(db);
  if (!webinars || !registrations || !attendance) {
    return NextResponse.json(
      { error: "Attendance storage is not yet initialized in this environment." },
      { status: 503 },
    );
  }

  try {
    const webinar = await webinars.findUnique({ where: { id: context.params.id } });
    if (!webinar) {
      return NextResponse.json({ error: "Private webinar not found." }, { status: 404 });
    }

    if (webinar.organizerId !== userId) {
      return NextResponse.json(
        { error: "Forbidden: only the webinar organizer can access attendance reports." },
        { status: 403 },
      );
    }

    const [regRows, attendanceRows] = await Promise.all([
      registrations.findMany({ where: { webinarId: webinar.id } }),
      attendance.findMany({ where: { webinarId: webinar.id }, orderBy: { joinedAt: "desc" } }),
    ]);

    const report = buildAttendanceReport({
      webinar,
      registrations: regRows,
      attendanceRecords: attendanceRows,
      requestedByUserId: userId,
    });

    const url = new URL(req.url);
    if (url.searchParams.get("format") === "csv") {
      const csv = exportAttendanceCsv(report, { requestedByUserId: userId });
      const safeFilename = webinar.slug.replace(/[^a-z0-9-]/gi, "-") || "webinar";
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeFilename}-attendance.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ report });
  } catch {
    return NextResponse.json({ error: "Unable to load attendance report." }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: { id: string } },
) {
  const webinars = getPrivateWebinarDelegate(db);
  const registrations = getWebinarRegistrationDelegate(db);
  const attendance = getWebinarAttendanceDelegate(db);
  if (!webinars || !registrations || !attendance) {
    return NextResponse.json(
      { error: "Attendance storage is not yet initialized in this environment." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = checkInSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid playback authorization payload." },
      { status: 400 },
    );
  }

  const secret = getSigningSecret();
  if (secret.length < 16) {
    return NextResponse.json(
      { error: "Webinar token signing is not configured in this environment." },
      { status: 503 },
    );
  }

  try {
    const webinar = await webinars.findUnique({ where: { id: context.params.id } });
    const registration = webinar
      ? await registrations.findFirst({
          where: { id: parsed.data.registrationId, webinarId: webinar.id },
        })
      : null;

    const decision = authorizeWebinarPlayback({
      webinar,
      registration,
      token: parsed.data.token,
      sessionFingerprint: parsed.data.sessionFingerprint,
      secret,
    });

    if (!decision.allowed) {
      return NextResponse.json(
        { error: decision.reason, code: decision.code },
        { status: decision.code === "WEBINAR_NOT_FOUND" ? 404 : 403 },
      );
    }

    if (registration) {
      await attendance.create({
        data: {
          webinarId: decision.webinarId,
          registrationId: decision.registrationId,
          email: decision.email,
          name: registration.name,
          joinedAt: new Date(),
          leftAt: null,
          durationMinutes: parsed.data.durationMinutes,
          sessionFingerprint: parsed.data.sessionFingerprint,
        },
      });
    }

    return NextResponse.json({
      authorized: true,
      playbackUrl: decision.playbackUrl,
      expiresAt: decision.expiresAt,
    });
  } catch {
    return NextResponse.json({ error: "Unable to authorize webinar playback." }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: { id: string } },
) {
  const userId = (await auth())?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const webinars = getPrivateWebinarDelegate(db);
  const attendance = getWebinarAttendanceDelegate(db);
  if (!webinars || !attendance) {
    return NextResponse.json(
      { error: "Attendance storage is not yet initialized in this environment." },
      { status: 503 },
    );
  }

  try {
    const webinar = await webinars.findFirst({
      where: { id: context.params.id, organizerId: userId },
    });
    if (!webinar) {
      return NextResponse.json({ error: "Private webinar not found." }, { status: 404 });
    }

    const result = await purgeExpiredAttendanceFromDb(
      attendance,
      webinar.id,
      webinar.retentionDays,
    );

    return NextResponse.json({
      webinarId: webinar.id,
      ...result,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to purge expired attendance records." },
      { status: 500 },
    );
  }
}
