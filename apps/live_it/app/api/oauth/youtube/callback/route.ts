import crypto from "crypto"
import { NextResponse, type NextRequest } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { assertDestinationQuota } from "@/lib/quotas"
import { encrypt } from "@/lib/stream-key"
import {
  YOUTUBE_OAUTH_PROVIDER,
  YOUTUBE_STATE_COOKIE,
  YouTubeApiError,
  exchangeYouTubeCode,
  fetchOrCreateReusableStreamKey,
  fetchYouTubeChannel,
  getRequestOrigin,
} from "@/lib/youtube"

export const dynamic = "force-dynamic"

class ChannelAlreadyLinkedError extends Error {
  constructor() {
    super("This YouTube channel is already connected to another PermaRelay account.")
    this.name = "ChannelAlreadyLinkedError"
  }
}

function redirectToProfile(origin: string, query: Record<string, string>) {
  const url = new URL("/profile", origin)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value)
  }
  const response = NextResponse.redirect(url)
  response.cookies.set({
    name: YOUTUBE_STATE_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/api/oauth/youtube",
    maxAge: 0,
  })
  return response
}

function statesMatch(received: string | null, expected: string | undefined): boolean {
  if (!received || !expected) return false
  const a = Buffer.from(received, "utf8")
  const b = Buffer.from(expected, "utf8")
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request)
  const session = await auth()

  if (!session?.user?.id) {
    const signInUrl = new URL("/signin", origin)
    signInUrl.searchParams.set("callbackUrl", "/profile")
    return NextResponse.redirect(signInUrl)
  }

  const { searchParams } = request.nextUrl
  const oauthError = searchParams.get("error")
  if (oauthError) {
    const mappedError = oauthError === "access_denied" ? "access_denied" : "oauth_failed"
    console.error("[youtube-oauth/callback] provider error", { oauthError, mappedError })
    return redirectToProfile(origin, { youtube_error: mappedError })
  }

  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const storedState = request.cookies.get(YOUTUBE_STATE_COOKIE)?.value

  if (!code || !statesMatch(state, storedState)) {
    console.error("[youtube-oauth/callback] invalid state or missing code", {
      hasCode: Boolean(code),
      hasStoredState: Boolean(storedState),
    })
    return redirectToProfile(origin, { youtube_error: "oauth_failed" })
  }

  try {
    const tokens = await exchangeYouTubeCode({ code, origin })
    const channel = await fetchYouTubeChannel(tokens.access_token)
    const streamInfo = await fetchOrCreateReusableStreamKey(tokens.access_token)

    const encryptedAccessToken = await encrypt(tokens.access_token)
    const encryptedRefreshToken = tokens.refresh_token
      ? await encrypt(tokens.refresh_token)
      : undefined
    const encryptedStreamKey = await encrypt(streamInfo.streamKey)

    const expiresAt =
      typeof tokens.expires_in === "number"
        ? Math.floor(Date.now() / 1000) + Math.floor(tokens.expires_in)
        : null

    const userId = session.user.id

    await db.$transaction(async (tx) => {
      const existingLink = await tx.account.findUnique({
        where: {
          provider_providerAccountId: {
            provider: YOUTUBE_OAUTH_PROVIDER,
            providerAccountId: channel.id,
          },
        },
        select: { userId: true },
      })

      if (existingLink && existingLink.userId !== userId) {
        throw new ChannelAlreadyLinkedError()
      }

      await tx.account.deleteMany({
        where: {
          userId,
          provider: YOUTUBE_OAUTH_PROVIDER,
          NOT: {
            providerAccountId: channel.id,
          },
        },
      })

      await tx.account.upsert({
        where: {
          provider_providerAccountId: {
            provider: YOUTUBE_OAUTH_PROVIDER,
            providerAccountId: channel.id,
          },
        },
        update: {
          userId,
          access_token: encryptedAccessToken,
          ...(encryptedRefreshToken ? { refresh_token: encryptedRefreshToken } : {}),
          expires_at: expiresAt,
          token_type: tokens.token_type ?? "Bearer",
          scope: tokens.scope ?? null,
          id_token: tokens.id_token ?? null,
        },
        create: {
          userId,
          type: "oauth",
          provider: YOUTUBE_OAUTH_PROVIDER,
          providerAccountId: channel.id,
          access_token: encryptedAccessToken,
          refresh_token: encryptedRefreshToken ?? null,
          expires_at: expiresAt,
          token_type: tokens.token_type ?? "Bearer",
          scope: tokens.scope ?? null,
          id_token: tokens.id_token ?? null,
        },
      })

      await tx.user.update({
        where: { id: userId },
        data: {
          streamKey: encryptedStreamKey,
          youtubeUserName: channel.handle,
        },
      })

      const youtubeLabel = channel.handle
        ? `YouTube (${channel.handle})`
        : "YouTube Channel"
      const existingYoutubeDest = await tx.streamDestination.findFirst({
        where: { userId, platform: "youtube" },
        orderBy: { createdAt: "asc" },
        select: { id: true, isEnabled: true },
      })

      const willAddEnabled = !existingYoutubeDest || !existingYoutubeDest.isEnabled
      let shouldEnable = true
      if (willAddEnabled) {
        const destQuota = await assertDestinationQuota(userId, 1)
        if (!destQuota.ok) shouldEnable = false
      }

      if (existingYoutubeDest) {
        await tx.streamDestination.update({
          where: { id: existingYoutubeDest.id },
          data: {
            label: youtubeLabel,
            rtmpUrl: "rtmps://a.rtmps.youtube.com:443/live2",
            encryptedStreamKey,
            isEnabled: existingYoutubeDest.isEnabled || shouldEnable,
            lastConnectedAt: new Date(),
          },
        })
      } else {
        await tx.streamDestination.create({
          data: {
            userId,
            platform: "youtube",
            label: youtubeLabel,
            rtmpUrl: "rtmps://a.rtmps.youtube.com:443/live2",
            encryptedStreamKey,
            isEnabled: shouldEnable,
            lastConnectedAt: new Date(),
          },
        })
      }
    })

    return redirectToProfile(origin, { youtube: "connected" })
  } catch (error) {
    if (error instanceof ChannelAlreadyLinkedError) {
      return redirectToProfile(origin, { youtube_error: "channel_already_linked" })
    }
    if (error instanceof YouTubeApiError) {
      console.error("[youtube-oauth/callback] YouTubeApiError", {
        code: error.code,
        message: error.message,
      })
      return redirectToProfile(origin, { youtube_error: error.code })
    }
    console.error("[youtube-oauth/callback] Unexpected error:", error)
    return redirectToProfile(origin, { youtube_error: "oauth_failed" })
  }
}
