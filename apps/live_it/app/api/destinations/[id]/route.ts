import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { assertDestinationQuota } from "@/lib/quotas";
import { encrypt } from "@/lib/stream-key";

export const dynamic = "force-dynamic";

type Ctx = { params: { id: string } | Promise<{ id: string }> };

const PLATFORMS = ["youtube", "twitch", "kick", "facebook", "linkedin", "custom_rtmp"] as const;
const TEE_UNSAFE_PATTERN = /[\s|\[\]\\'"\u0000-\u001f\u007f]/;
const STREAM_KEY_PATTERN = /^[A-Za-z0-9_~.:/?=&-]{1,300}$/;

function isValidRtmpUrl(value: string): boolean {
  if (TEE_UNSAFE_PATTERN.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "rtmp:" && parsed.protocol !== "rtmps:") return false;
    if (!parsed.hostname) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const updateDestinationSchema = z
  .object({
    platform: z.enum(PLATFORMS).optional(),
    label: z.string().trim().min(1, "Label cannot be empty").max(100, "Label must be 100 characters or fewer").optional(),
    rtmpUrl: z
      .string()
      .trim()
      .min(1, "RTMP URL cannot be empty")
      .max(500, "RTMP URL is too long")
      .refine(isValidRtmpUrl, "Must be a valid rtmp:// or rtmps:// ingest URL")
      .optional(),
    streamKey: z
      .string()
      .trim()
      .min(1, "Stream key cannot be empty")
      .max(300, "Stream key is too long")
      .refine(
        (v) => !TEE_UNSAFE_PATTERN.test(v) && STREAM_KEY_PATTERN.test(v),
        "Stream key contains unsupported characters",
      )
      .optional(),
    isEnabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: "No fields provided to update" });

function serializeDestination(d: {
  id: string;
  platform: string;
  label: string;
  rtmpUrl: string;
  encryptedStreamKey: string;
  isEnabled: boolean;
  lastConnectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: d.id,
    platform: d.platform,
    label: d.label,
    rtmpUrl: d.rtmpUrl,
    isEnabled: d.isEnabled,
    hasKey: Boolean(d.encryptedStreamKey),
    maskedKey: d.encryptedStreamKey ? "••••••••••••" : null,
    lastConnectedAt: d.lastConnectedAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

export async function PATCH(req: Request, ctx: Ctx) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  const existing = await db.streamDestination.findFirst({
    where: { id, userId },
    select: { id: true, isEnabled: true },
  });
  if (!existing) return NextResponse.json({ error: "Destination not found" }, { status: 404 });

  const body = await req.json().catch(() => null);
  const parsed = updateDestinationSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: issue?.message ?? "Invalid update payload" },
      { status: 400 },
    );
  }

  try {
    const { platform, label, rtmpUrl, streamKey, isEnabled } = parsed.data;

    if (isEnabled === true && !existing.isEnabled) {
      const destQuota = await assertDestinationQuota(userId, 1);
      if (!destQuota.ok) {
        return NextResponse.json(
          { error: destQuota.error, code: destQuota.code },
          { status: 402 },
        );
      }
    }

    const data: {
      platform?: (typeof PLATFORMS)[number];
      label?: string;
      rtmpUrl?: string;
      encryptedStreamKey?: string;
      isEnabled?: boolean;
    } = {};

    if (platform !== undefined) data.platform = platform;
    if (label !== undefined) data.label = label;
    if (rtmpUrl !== undefined) data.rtmpUrl = rtmpUrl;
    if (isEnabled !== undefined) data.isEnabled = isEnabled;
    if (streamKey !== undefined) data.encryptedStreamKey = await encrypt(streamKey);

    const updated = await db.streamDestination.update({
      where: { id: existing.id },
      data,
    });

    return NextResponse.json({ destination: serializeDestination(updated) });
  } catch {
    return NextResponse.json({ error: "Unable to update destination" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  try {
    const deleted = await db.streamDestination.deleteMany({
      where: { id, userId },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ error: "Destination not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Unable to delete destination" }, { status: 500 });
  }
}
