import crypto from "crypto"
import { NextResponse, type NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import {
  TWITCH_STATE_COOKIE,
  TwitchApiError,
  buildTwitchAuthUrl,
  getRequestOrigin,
  isTwitchOAuthConfigured,
} from "@/lib/twitch"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request)
  const session = await auth()

  if (!session?.user?.id) {
    const accept = request.headers.get("accept") || ""
    if (accept.includes("text/html")) {
      const signInUrl = new URL("/signin", origin)
      signInUrl.searchParams.set("callbackUrl", "/destinations")
      return NextResponse.redirect(signInUrl)
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (!isTwitchOAuthConfigured()) {
    const redirectUrl = new URL("/destinations", origin)
    redirectUrl.searchParams.set("twitch_error", "not_configured")
    return NextResponse.redirect(redirectUrl)
  }

  try {
    const state = crypto.randomBytes(32).toString("hex")
    const authUrl = buildTwitchAuthUrl({ origin, state })

    const response = NextResponse.redirect(authUrl)
    response.cookies.set({
      name: TWITCH_STATE_COOKIE,
      value: state,
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/api/oauth/twitch",
      maxAge: 60 * 10,
    })

    return response
  } catch (error) {
    const errorCode = error instanceof TwitchApiError ? error.code : "oauth_failed"
    console.error("[twitch-oauth/connect] Failed to initiate Twitch OAuth", {
      code: errorCode,
      message: error instanceof Error ? error.message : "Unknown error",
    })
    const redirectUrl = new URL("/destinations", origin)
    redirectUrl.searchParams.set("twitch_error", errorCode)
    return NextResponse.redirect(redirectUrl)
  }
}
