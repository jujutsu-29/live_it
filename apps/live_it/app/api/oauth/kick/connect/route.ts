import crypto from "crypto"
import { NextResponse, type NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import {
  KICK_PKCE_COOKIE,
  KICK_STATE_COOKIE,
  buildKickAuthUrl,
  derivePkceChallenge,
  generatePkceVerifier,
  getRequestOrigin,
  isKickOAuthConfigured,
} from "@/lib/kick"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request)
  const session = await auth()

  if (!session?.user?.id) {
    const signInUrl = new URL("/signin", origin)
    signInUrl.searchParams.set("callbackUrl", "/destinations")
    return NextResponse.redirect(signInUrl)
  }

  if (!isKickOAuthConfigured()) {
    const destinationsUrl = new URL("/destinations", origin)
    destinationsUrl.searchParams.set("kick_error", "not_configured")
    return NextResponse.redirect(destinationsUrl)
  }

  const state = crypto.randomBytes(32).toString("hex")
  const codeVerifier = generatePkceVerifier()
  const codeChallenge = derivePkceChallenge(codeVerifier)
  const authUrl = buildKickAuthUrl({ origin, state, codeChallenge })

  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: origin.startsWith("https://"),
    path: "/api/oauth/kick",
    maxAge: 600,
  }

  const response = NextResponse.redirect(authUrl)
  response.cookies.set({
    name: KICK_STATE_COOKIE,
    value: state,
    ...cookieOptions,
  })
  response.cookies.set({
    name: KICK_PKCE_COOKIE,
    value: codeVerifier,
    ...cookieOptions,
  })

  return response
}
