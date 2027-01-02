import crypto from "crypto"
import { NextResponse, type NextRequest } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { assertDestinationQuota } from "@/lib/quotas"
import { encrypt } from "@/lib/stream-key"
import {
  TWITCH_OAUTH_PROVIDER,
  TWITCH_RTMP_URL,
  TWITCH_STATE_COOKIE,
  TwitchApiError,
  exchangeTwitchCode,
  fetchTwitchStreamKey,
  fetchTwitchUser,
  getRequestOrigin,
} from "@/lib/twitch"

export const dynamic = "force-dynamic"

function redirectToDestinations(origin: string, query: Record<string, string>) {
  const url = new URL("/destinations", origin)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value)
  }
  const response = NextResponse.redirect(url)
  response.cookies.set({
    name: TWITCH_STATE_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/api/oauth/twitch",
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
    signInUrl.searchParams.set("callbackUrl", "/destinations")
    return NextResponse.redirect(signInUrl)
  }

  const { searchParams } = request.nextUrl
  const oauthError = searchParams.get("error")
  if (oauthError) {
    const mappedError = oauthError === "access_denied" ? "access_denied" : "oauth_failed"
    console.error("[twitch-oauth/callback] provider error", { oauthError, mappedError })
    return redirectToDestinations(origin, { twitch_error: mappedError })
  }

  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const storedState = request.cookies.get(TWITCH_STATE_COOKIE)?.value

  if (!code || !statesMatch(state, storedState)) {
    console.error("[twitch-oauth/callback] invalid state or missing code", {
      hasCode: Boolean(code),
      hasStoredState: Boolean(storedState),
    })
    return redirectToDestinations(origin, { twitch_error: "oauth_failed" })
  }

  try {
    const tokens = await exchangeTwitchCode({ code, origin })
    const twitchUser = await fetchTwitchUser(tokens.access_token)
    const streamInfo = await fetchTwitchStreamKey(tokens.access_token, twitchUser.id)

    const encryptedAccessToken = await encrypt(tokens.access_token)
    const encryptedRefreshToken = tokens.refresh_token
      ? await encrypt(tokens.refresh_token)
      : undefined
    const encryptedStreamKey = await encrypt(streamInfo.streamKey)

    const expiresAt =
      typeof tokens.expires_in === "number"
        ? Math.floor(Date.now() / 1000) + Math.floor(tokens.expires_in)
        : null

    const normalizedScope = Array.isArray(tokens.scope)
      ? tokens.scope.join(" ")
      : tokens.scope ?? null

    const userId = session.user.id
    const destinationLabel = `Twitch (@${twitchUser.login})`

    const existingDestination = await db.streamDestination.findFirst({
      where: {
        userId,
        platform: "twitch",
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        id: true,
        isEnabled: true,
      },
    })

    const willAddEnabled = !existingDestination || !existingDestination.isEnabled
    let shouldEnable = true
    if (willAddEnabled) {
      const destQuota = await assertDestinationQuota(userId, 1)
      if (!destQuota.ok) shouldEnable = false
    }

    await db.$transaction(async (tx) => {
      await tx.account.deleteMany({
        where: {
          userId,
          provider: TWITCH_OAUTH_PROVIDER,
          NOT: {
            providerAccountId: twitchUser.id,
          },
        },
      })

      await tx.account.upsert({
        where: {
          provider_providerAccountId: {
            provider: TWITCH_OAUTH_PROVIDER,
            providerAccountId: twitchUser.id,
          },
        },
        update: {
          userId,
          access_token: encryptedAccessToken,
          ...(encryptedRefreshToken ? { refresh_token: encryptedRefreshToken } : {}),
          expires_at: expiresAt,
          token_type: tokens.token_type ?? "bearer",
          scope: normalizedScope,
        },
        create: {
          userId,
          type: "oauth",
          provider: TWITCH_OAUTH_PROVIDER,
          providerAccountId: twitchUser.id,
          access_token: encryptedAccessToken,
          refresh_token: encryptedRefreshToken ?? null,
          expires_at: expiresAt,
          token_type: tokens.token_type ?? "bearer",
          scope: normalizedScope,
        },
      })

      if (existingDestination) {
        await tx.streamDestination.update({
          where: { id: existingDestination.id },
          data: {
            label: destinationLabel,
            rtmpUrl: TWITCH_RTMP_URL,
            encryptedStreamKey,
            isEnabled: existingDestination.isEnabled || shouldEnable,
            lastConnectedAt: new Date(),
          },
        })
      } else {
        await tx.streamDestination.create({
          data: {
            userId,
            platform: "twitch",
            label: destinationLabel,
            rtmpUrl: TWITCH_RTMP_URL,
            encryptedStreamKey,
            isEnabled: shouldEnable,
            lastConnectedAt: new Date(),
          },
        })
      }
    })

    return redirectToDestinations(
      origin,
      shouldEnable ? { twitch: "connected" } : { twitch: "connected_paused" },
    )
  } catch (error) {
    if (error instanceof TwitchApiError) {
      console.error("[twitch-oauth/callback] TwitchApiError", {
        code: error.code,
        message: error.message,
      })
      return redirectToDestinations(origin, { twitch_error: error.code })
    }
    console.error("[twitch-oauth/callback] Unexpected error", {
      message: error instanceof Error ? error.message : "Unknown error",
    })
    return redirectToDestinations(origin, { twitch_error: "oauth_failed" })
  }
}
