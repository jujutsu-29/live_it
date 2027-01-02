import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { createPrismaBillingStore, resolveEffectiveUserQuotas } from "@/lib/billing/subscriptions";
import { KICK_OAUTH_PROVIDER } from "@/lib/kick";
import { assertDestinationQuota } from "@/lib/quotas";
import { encrypt } from "@/lib/stream-key";
import { TWITCH_OAUTH_PROVIDER } from "@/lib/twitch";
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube";

export const dynamic = "force-dynamic";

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

const createDestinationSchema = z.object({
  platform: z.enum(PLATFORMS),
  label: z.string().trim().min(1, "Label is required").max(100, "Label must be 100 characters or fewer"),
  rtmpUrl: z
    .string()
    .trim()
    .min(1, "RTMP URL is required")
    .max(500, "RTMP URL is too long")
    .refine(isValidRtmpUrl, "Must be a valid rtmp:// or rtmps:// ingest URL"),
  streamKey: z
    .string()
    .trim()
    .min(1, "Stream key is required")
    .max(300, "Stream key is too long")
    .refine(
      (v) => !TEE_UNSAFE_PATTERN.test(v) && STREAM_KEY_PATTERN.test(v),
      "Stream key contains unsupported characters",
    ),
  isEnabled: z.boolean().optional().default(true),
});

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

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const [rows, oauthAccounts, userRecord, effectiveQuotas] = await Promise.all([
      db.streamDestination.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
      }),
      db.account.findMany({
        where: {
          userId,
          provider: {
            in: [YOUTUBE_OAUTH_PROVIDER, TWITCH_OAUTH_PROVIDER, KICK_OAUTH_PROVIDER],
          },
        },
        select: { provider: true },
      }),
      db.user.findUnique({
        where: { id: userId },
        select: { streamKey: true, youtubeUserName: true },
      }),
      resolveEffectiveUserQuotas(userId, createPrismaBillingStore(db)),
    ]);

    const connectedProviders = new Set(oauthAccounts.map((a) => a.provider));
    const youtubeConnected = connectedProviders.has(YOUTUBE_OAUTH_PROVIDER);
    const hasYoutubeDest = rows.some((r) => r.platform === "youtube");

    let allRows = rows;
    if (youtubeConnected && userRecord?.streamKey && !hasYoutubeDest) {
      const currentEnabled = rows.filter((r) => r.isEnabled).length;
      const shouldEnable = currentEnabled < effectiveQuotas.maxMultistreamDestinations;
      const created = await db.streamDestination.create({
        data: {
          userId,
          platform: "youtube",
          label: userRecord.youtubeUserName
            ? `YouTube (${userRecord.youtubeUserName})`
            : "YouTube Channel",
          rtmpUrl: "rtmps://a.rtmps.youtube.com:443/live2",
          encryptedStreamKey: userRecord.streamKey,
          isEnabled: shouldEnable,
          lastConnectedAt: new Date(),
        },
      });
      allRows = [created, ...rows];
    }

    const destinations = allRows.map(serializeDestination);
    const activeCount = destinations.filter((d) => d.isEnabled).length;
    return NextResponse.json({
      destinations,
      activeCount,
      planLimit: {
        planName: effectiveQuotas.planName,
        maxActiveDestinations: effectiveQuotas.maxMultistreamDestinations,
      },
      connectedOAuth: {
        youtube: youtubeConnected,
        twitch: connectedProviders.has(TWITCH_OAUTH_PROVIDER),
        kick: connectedProviders.has(KICK_OAUTH_PROVIDER),
      },
    });
  } catch {
    return NextResponse.json({ error: "Destinations unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = createDestinationSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: issue?.message ?? "Invalid destination payload" },
      { status: 400 },
    );
  }

  try {
    const { platform, label, rtmpUrl, streamKey, isEnabled } = parsed.data;

    if (isEnabled) {
      const destQuota = await assertDestinationQuota(userId, 1);
      if (!destQuota.ok) {
        return NextResponse.json(
          { error: destQuota.error, code: destQuota.code },
          { status: 402 },
        );
      }
    }

    const encryptedStreamKey = await encrypt(streamKey);

    const created = await db.streamDestination.create({
      data: {
        userId,
        platform,
        label,
        rtmpUrl,
        encryptedStreamKey,
        isEnabled,
      },
    });

    return NextResponse.json({ destination: serializeDestination(created) }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to create destination" }, { status: 500 });
  }
}
