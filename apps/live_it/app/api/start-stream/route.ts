import { type NextRequest, NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  createPrismaBillingStore,
  resolveEffectiveUserQuotas,
} from "@/lib/billing/subscriptions"
import {
  assertChannelStreamingQuota,
  createPrismaChannelQuotaStore,
} from "@/lib/channel-quotas"
import { assertStreamStartQuota } from "@/lib/quotas"
import { getDecryptedUserStreamKey } from "@/lib/stream-key"
import { callWorker } from "@/lib/worker-client"
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube"
import type { OverlayPresetDelegate } from "@/lib/overlays/types"

interface StartStreamBody {
  id?: string
  videoId?: string
  overlayPresetId?: string
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    const userId = session?.user?.id

    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      )
    }

    let body: StartStreamBody
    try {
      body = (await request.json()) as StartStreamBody
    } catch {
      return NextResponse.json(
        { error: "Invalid request payload" },
        { status: 400 },
      )
    }

    const videoId = (body.id ?? body.videoId ?? "").trim()
    if (!videoId) {
      return NextResponse.json(
        { error: "Video ID is required" },
        { status: 400 },
      )
    }

    const video = await db.video.findUnique({
      where: { id: videoId },
      select: {
        id: true,
        userId: true,
        s3Key: true,
        status: true,
        title: true,
      },
    })

    if (!video) {
      return NextResponse.json(
        { error: "Video not found" },
        { status: 404 },
      )
    }

    if (video.userId !== userId) {
      return NextResponse.json(
        { error: "You do not have permission to stream this video" },
        { status: 403 },
      )
    }

    if (video.status === "streaming") {
      return NextResponse.json(
        { error: "This video is already live" },
        { status: 409 },
      )
    }

    if (!video.s3Key) {
      return NextResponse.json(
        { error: "Video file is not ready for broadcasting" },
        { status: 400 },
      )
    }

    const quota = await assertStreamStartQuota(userId)
    if (!quota.ok) {
      return NextResponse.json(
        { error: quota.error, code: quota.code },
        { status: 429 },
      )
    }

    const streamKey = await getDecryptedUserStreamKey(userId)
    if (!streamKey) {
      return NextResponse.json(
        {
          error:
            "YouTube stream key is not configured. Please add your stream key in Profile settings.",
        },
        { status: 400 },
      )
    }

    const [effectiveQuotas, youtubeAccount] = await Promise.all([
      resolveEffectiveUserQuotas(userId, createPrismaBillingStore(db)),
      db.account.findFirst({
        where: { userId, provider: YOUTUBE_OAUTH_PROVIDER },
        select: { providerAccountId: true },
      }),
    ])

    const channelQuota = await assertChannelStreamingQuota({
      userId,
      userEmail: session?.user?.email ?? null,
      youtubeChannelId: youtubeAccount?.providerAccountId ?? null,
      rawStreamKey: streamKey,
      planId: effectiveQuotas.planId,
      store: createPrismaChannelQuotaStore(db),
    })

    if (!channelQuota.ok) {
      return NextResponse.json(
        {
          error: channelQuota.error,
          code: channelQuota.code,
          upgradeRequired: channelQuota.upgradeRequired,
          remainingMinutes: channelQuota.remainingMinutes,
        },
        { status: channelQuota.code === "LIGHTSAIL_TRANSFER_CAP_REACHED" ? 429 : 402 },
      )
    }

    let overlayConfig: unknown = undefined
    const overlayPresetId =
      typeof body.overlayPresetId === "string" ? body.overlayPresetId.trim() : ""
    if (overlayPresetId) {
      const overlayDelegate = (
        db as unknown as { overlayPreset?: OverlayPresetDelegate }
      ).overlayPreset
      if (overlayDelegate) {
        const preset = await overlayDelegate.findFirst({
          where: { id: overlayPresetId, userId },
        })
        if (!preset) {
          return NextResponse.json(
            { error: "Selected Brand Kit overlay preset was not found." },
            { status: 404 },
          )
        }
        overlayConfig = preset.config
      }
    }

    const workerRes = await callWorker("/start-stream", {
      id: video.id,
      userId,
      streamKey,
      ...(overlayConfig ? { overlayConfig } : {}),
    })

    if (!workerRes.ok) {
      return NextResponse.json(
        { error: workerRes.error || "Failed to start broadcast" },
        { status: workerRes.status >= 400 ? workerRes.status : 502 },
      )
    }

    return NextResponse.json(
      {
        success: true,
        streamId: video.id,
        status: "streaming",
        startedAt: new Date().toISOString(),
        message: "Broadcast queued successfully",
      },
      { status: 202 },
    )
  } catch (error) {
    console.error("Start stream route error:", error)
    return NextResponse.json(
      { error: "Unable to start stream. Please try again." },
      { status: 500 },
    )
  }
}
