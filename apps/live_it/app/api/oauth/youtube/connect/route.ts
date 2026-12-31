import crypto from "crypto"
import { NextResponse, type NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import {
  YOUTUBE_STATE_COOKIE,
  buildYouTubeAuthUrl,
  getRequestOrigin,
} from "@/lib/youtube"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request)
  const session = await auth()

  if (!session?.user?.id) {
    const accept = request.headers.get("accept") || ""
    if (accept.includes("text/html")) {
      const signInUrl = new URL("/signin", origin)
      signInUrl.searchParams.set("callbackUrl", "/profile")
      return NextResponse.redirect(signInUrl)
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const state = crypto.randomBytes(32).toString("hex")
    const authUrl = buildYouTubeAuthUrl({ origin, state })

    const response = NextResponse.redirect(authUrl)
    response.cookies.set({
      name: YOUTUBE_STATE_COOKIE,
      value: state,
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/api/oauth/youtube",
      maxAge: 60 * 10,
    })

    return response
  } catch (error) {
    console.error("[youtube-oauth/connect] Failed to initiate YouTube OAuth:", error)
    const redirectUrl = new URL("/profile", origin)
    redirectUrl.searchParams.set("youtube_error", "oauth_failed")
    return NextResponse.redirect(redirectUrl)
  }
}
