import crypto from "crypto"
import { NextResponse, type NextRequest } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  KICK_OAUTH_PROVIDER,
  KICK_PKCE_COOKIE,
  KICK_STATE_COOKIE,
  KickApiError,
  exchangeKickCode,
  fetchKickStreamKey,
  fetchKickUser,
  getRequestOrigin,
} from "@/lib/kick"
import { assertDestinationQuota } from "@/lib/quotas"
import { encrypt } from "@/lib/stream-key"

export const dynamic = "force-dynamic"

function redirectToDestinations(origin: string, query: Record<string, string>) {
  const url = new URL("/destinations", origin)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value)
  }
  const clearOptions = {
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: origin.startsWith("https://"),
    path: "/api/oauth/kick",
    maxAge: 0,
  }
  const response = NextResponse.redirect(url)
  response.cookies.set({ name: KICK_STATE_COOKIE, ...clearOptions })
  response.cookies.set({ name: KICK_PKCE_COOKIE, ...clearOptions })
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
    console.error("[kick-oauth/callback] provider error", { oauthError, mappedError })
    return redirectToDestinations(origin, { kick_error: mappedError })
  }

  const code = searchParams.get("code")
  const state = searchParams.get("state")
  const storedState = request.cookies.get(KICK_STATE_COOKIE)?.value
  const codeVerifier = request.cookies.get(KICK_PKCE_COOKIE)?.value

  if (!code || !codeVerifier || !statesMatch(state, storedState)) {
    console.error("[kick-oauth/callback] invalid state or missing code/verifier", {
      hasCode: Boolean(code),
      hasStoredState: Boolean(storedState),
      hasVerifier: Boolean(codeVerifier),
    })
    return redirectToDestinations(origin, { kick_error: "oauth_failed" })
  }

  try {
    const tokens = await exchangeKickCode({ code, origin, codeVerifier })
    const kickUser = await fetchKickUser(tokens.access_token)
    const streamInfo = await fetchKickStreamKey(tokens.access_token)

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
    const destinationLabel = `Kick (@${kickUser.username})`

    const existingDestination = await db.streamDestination.findFirst({
      where: {
        userId,
        platform: "kick",
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        id: true,
        isEnabled: true,
      },
    })

    const willAddEnabledDestination = !existingDestination || !existingDestination.isEnabled
    let shouldEnable = true
    if (willAddEnabledDestination) {
      const destQuota = await assertDestinationQuota(userId, 1)
      if (!destQuota.ok) {
        shouldEnable = false
      }
    }

    await db.$transaction(async (tx) => {
      await tx.account.deleteMany({
        where: {
          userId,
          provider: KICK_OAUTH_PROVIDER,
          NOT: {
            providerAccountId: kickUser.id,
          },
        },
      })

      await tx.account.upsert({
        where: {
          provider_providerAccountId: {
            provider: KICK_OAUTH_PROVIDER,
            providerAccountId: kickUser.id,
          },
        },
        update: {
          userId,
          access_token: encryptedAccessToken,
          ...(encryptedRefreshToken ? { refresh_token: encryptedRefreshToken } : {}),
          expires_at: expiresAt,
          token_type: tokens.token_type ?? "Bearer",
          scope: tokens.scope ?? null,
        },
        create: {
          userId,
          type: "oauth",
          provider: KICK_OAUTH_PROVIDER,
          providerAccountId: kickUser.id,
          access_token: encryptedAccessToken,
          refresh_token: encryptedRefreshToken ?? null,
          expires_at: expiresAt,
          token_type: tokens.token_type ?? "Bearer",
          scope: tokens.scope ?? null,
        },
      })

      if (existingDestination) {
        await tx.streamDestination.update({
          where: { id: existingDestination.id },
          data: {
            label: destinationLabel,
            rtmpUrl: streamInfo.rtmpUrl,
            encryptedStreamKey,
            isEnabled: existingDestination.isEnabled || shouldEnable,
            lastConnectedAt: new Date(),
          },
        })
      } else {
        await tx.streamDestination.create({
          data: {
            userId,
            platform: "kick",
            label: destinationLabel,
            rtmpUrl: streamInfo.rtmpUrl,
            encryptedStreamKey,
            isEnabled: shouldEnable,
            lastConnectedAt: new Date(),
          },
        })
      }
    })

    return redirectToDestinations(
      origin,
      shouldEnable ? { kick: "connected" } : { kick: "connected_paused" },
    )
  } catch (error) {
    if (error instanceof KickApiError) {
      console.error("[kick-oauth/callback] KickApiError", {
        code: error.code,
        message: error.message,
      })
      return redirectToDestinations(origin, { kick_error: error.code })
    }
    console.error("[kick-oauth/callback] Unexpected error:", error)
    return redirectToDestinations(origin, { kick_error: "oauth_failed" })
  }
}
