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
import { decrypt, encrypt, getDecryptedUserStreamKey } from "@/lib/stream-key"
import { callWorker } from "@/lib/worker-client"
import {
  YOUTUBE_OAUTH_PROVIDER,
  YouTubeApiError,
  createAndBindYouTubeBroadcast,
  isYouTubePrivacyStatus,
  refreshYouTubeAccessToken,
  type YouTubeBroadcastInfo,
  type YouTubePrivacyStatus,
} from "@/lib/youtube"
import type { OverlayPresetDelegate } from "@/lib/overlays/types"

const TOKEN_REFRESH_SKEW_SECONDS = 120

interface StartStreamBody {
  id?: string
  videoId?: string
  overlayPresetId?: string
  broadcastTitle?: string
  privacyStatus?: YouTubePrivacyStatus
  createBroadcast?: boolean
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

    const [effectiveQuotas, savedDestinations, youtubeAccount] = await Promise.all([
      resolveEffectiveUserQuotas(userId, createPrismaBillingStore(db)),
      db.streamDestination.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
      }),
      db.account.findFirst({
        where: { userId, provider: YOUTUBE_OAUTH_PROVIDER },
        select: {
          id: true,
          providerAccountId: true,
          access_token: true,
          refresh_token: true,
          expires_at: true,
        },
      }),
    ])

    let activeDestinations: Array<{
      platform: string
      label: string
      rtmpUrl: string
      streamKey: string
    }>

    if (savedDestinations.length > 0) {
      const enabledRows = savedDestinations
        .filter((d) => d.isEnabled)
        .slice(0, effectiveQuotas.maxMultistreamDestinations)

      if (enabledRows.length === 0) {
        return NextResponse.json(
          {
            error:
              "No active destination is enabled. Enable at least one channel on Destinations before going live.",
          },
          { status: 400 },
        )
      }

      activeDestinations = await Promise.all(
        enabledRows.map(async (row) => ({
          platform: row.platform,
          label: row.label,
          rtmpUrl: row.rtmpUrl,
          streamKey: await decrypt(row.encryptedStreamKey),
        })),
      )
    } else {
      const legacyStreamKey = await getDecryptedUserStreamKey(userId)
      if (!legacyStreamKey) {
        return NextResponse.json(
          {
            error:
              "YouTube stream key is not configured. Please add your stream key in Profile settings.",
          },
          { status: 400 },
        )
      }
      activeDestinations = [
        {
          platform: "youtube",
          label: "YouTube",
          rtmpUrl: "rtmps://a.rtmps.youtube.com:443/live2",
          streamKey: legacyStreamKey,
        },
      ]
    }

    const hasYouTubeDestination = activeDestinations.some(
      (d) => d.platform === "youtube",
    )

    const channelQuota = await assertChannelStreamingQuota({
      userId,
      userEmail: session?.user?.email ?? null,
      youtubeChannelId: hasYouTubeDestination
        ? (youtubeAccount?.providerAccountId ?? null)
        : null,
      rawStreamKey: activeDestinations[0].streamKey,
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

    const hasRequestedPrivacy = body.privacyStatus !== undefined
    if (hasRequestedPrivacy && !isYouTubePrivacyStatus(body.privacyStatus)) {
      return NextResponse.json(
        { error: "Invalid YouTube privacy status. Must be public, unlisted, or private." },
        { status: 400 },
      )
    }

    const shouldCreateBroadcast = Boolean(
      hasYouTubeDestination &&
        youtubeAccount?.access_token &&
        (hasRequestedPrivacy || body.createBroadcast === true),
    )

    let youtubeBroadcast: Pick<
      YouTubeBroadcastInfo,
      "broadcastId" | "watchUrl" | "privacyStatus"
    > | null = null

    if (shouldCreateBroadcast && youtubeAccount?.access_token) {
      const targetPrivacy: YouTubePrivacyStatus = isYouTubePrivacyStatus(body.privacyStatus)
        ? body.privacyStatus
        : "unlisted"
      const broadcastTitle =
        typeof body.broadcastTitle === "string" && body.broadcastTitle.trim()
          ? body.broadcastTitle.trim()
          : video.title

      try {
        let accessToken = await decrypt(youtubeAccount.access_token)
        const nowSeconds = Math.floor(Date.now() / 1000)
        const isExpiring =
          typeof youtubeAccount.expires_at === "number" &&
          youtubeAccount.expires_at <= nowSeconds + TOKEN_REFRESH_SKEW_SECONDS

        if (isExpiring && youtubeAccount.refresh_token) {
          const decryptedRefreshToken = await decrypt(youtubeAccount.refresh_token)
          const refreshed = await refreshYouTubeAccessToken(decryptedRefreshToken)
          accessToken = refreshed.access_token

          const encryptedAccessToken = await encrypt(refreshed.access_token)
          const encryptedRefreshToken = refreshed.refresh_token
            ? await encrypt(refreshed.refresh_token)
            : undefined
          const newExpiresAt =
            typeof refreshed.expires_in === "number"
              ? Math.floor(Date.now() / 1000) + Math.floor(refreshed.expires_in)
              : null

          await db.account.update({
            where: { id: youtubeAccount.id },
            data: {
              access_token: encryptedAccessToken,
              ...(encryptedRefreshToken ? { refresh_token: encryptedRefreshToken } : {}),
              expires_at: newExpiresAt,
            },
          })
        }

        const created = await createAndBindYouTubeBroadcast({
          accessToken,
          title: broadcastTitle,
          privacyStatus: targetPrivacy,
        })

        youtubeBroadcast = {
          broadcastId: created.broadcastId,
          watchUrl: created.watchUrl,
          privacyStatus: created.privacyStatus,
        }
      } catch (err) {
        if (err instanceof YouTubeApiError) {
          const status =
            err.code === "live_not_enabled" || err.code === "access_denied" ? 403 : 400
          return NextResponse.json({ error: err.message, code: err.code }, { status })
        }
        throw err
      }
    }

    const workerRes = await callWorker("/start-stream", {
      id: video.id,
      userId,
      streamKey: activeDestinations[0].streamKey,
      destinations: activeDestinations,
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
        destinationLabels: activeDestinations.map((d) => d.label),
        ...(youtubeBroadcast ? { youtubeBroadcast } : {}),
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
