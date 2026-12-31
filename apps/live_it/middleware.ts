import { NextResponse, type NextRequest } from "next/server"
import { features, type FeatureFlag } from "@/lib/features"

const GATED_PAGE_ROUTES: Array<{ prefix: string; flag: FeatureFlag }> = [
  { prefix: "/studio", flag: "studio" },
  { prefix: "/schedule", flag: "schedule" },
  { prefix: "/youtube-links", flag: "youtubeLinks" },
  { prefix: "/videoList", flag: "legacyVideoList" },
  { prefix: "/forgot-password", flag: "forgotPassword" },
]

const GATED_API_ROUTES: Array<{ prefix: string; flag: FeatureFlag }> = [
  { prefix: "/api/start-stream", flag: "studio" },
  { prefix: "/api/stop-stream", flag: "studio" },
  { prefix: "/api/stream-stats", flag: "studio" },
  { prefix: "/api/oauth/youtube", flag: "studio" },
  { prefix: "/api/schedule", flag: "schedule" },
  { prefix: "/api/download", flag: "videoDownload" },
  { prefix: "/api/videos", flag: "legacyVideoList" },
]

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  for (const route of GATED_API_ROUTES) {
    if (matchesPrefix(pathname, route.prefix) && !features[route.flag]) {
      return NextResponse.json({ error: "Not Found" }, { status: 404 })
    }
  }

  for (const route of GATED_PAGE_ROUTES) {
    if (matchesPrefix(pathname, route.prefix) && !features[route.flag]) {
      return NextResponse.rewrite(new URL("/not-found", request.url))
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    "/studio/:path*",
    "/schedule/:path*",
    "/youtube-links/:path*",
    "/videoList/:path*",
    "/forgot-password/:path*",
    "/api/start-stream/:path*",
    "/api/stop-stream/:path*",
    "/api/stream-stats/:path*",
    "/api/oauth/youtube/:path*",
    "/api/schedule/:path*",
    "/api/download/:path*",
    "/api/videos/:path*",
  ],
}
