import { NextResponse, type NextRequest } from "next/server"
import { features, type FeatureFlag } from "@/lib/features"

const GATED_PAGE_ROUTES: Array<{ prefix: string; flag: FeatureFlag }> = [
  { prefix: "/studio", flag: "studio" },
  { prefix: "/schedule", flag: "schedule" },
  { prefix: "/youtube-links", flag: "youtubeLinks" },
  { prefix: "/videoList", flag: "legacyVideoList" },
  { prefix: "/forgot-password", flag: "forgotPassword" },
  { prefix: "/playlists", flag: "playlists" },
  { prefix: "/obs-relay", flag: "obsRelay" },
  { prefix: "/destinations", flag: "destinations" },
  { prefix: "/recordings", flag: "recordings" },
  { prefix: "/chat", flag: "unifiedChat" },
  { prefix: "/overlays", flag: "overlays" },
  { prefix: "/health", flag: "streamHealth" },
  { prefix: "/growth", flag: "creatorGrowth" },
  { prefix: "/watch", flag: "creatorGrowth" },
  { prefix: "/analytics", flag: "audienceAnalytics" },
  { prefix: "/billing", flag: "billing" },
  { prefix: "/clips", flag: "aiPostProd" },
  { prefix: "/team", flag: "teamWorkspaces" },
  { prefix: "/webinars", flag: "privateWebinars" },
]

const GATED_API_ROUTES: Array<{ prefix: string; flag: FeatureFlag; exact?: boolean }> = [
  { prefix: "/api/start-stream", flag: "studio" },
  { prefix: "/api/stop-stream", flag: "studio" },
  { prefix: "/api/stream-stats", flag: "studio" },
  { prefix: "/api/oauth/youtube", flag: "studio", exact: true },
  { prefix: "/api/schedule", flag: "schedule" },
  { prefix: "/api/download", flag: "videoDownload" },
  { prefix: "/api/videos", flag: "legacyVideoList" },
  { prefix: "/api/playlists", flag: "playlists" },
  { prefix: "/api/ingest", flag: "obsRelay" },
  { prefix: "/api/destinations", flag: "destinations" },
  { prefix: "/api/recordings", flag: "recordings" },
  { prefix: "/api/chat", flag: "unifiedChat" },
  { prefix: "/api/overlays", flag: "overlays" },
  { prefix: "/api/telemetry", flag: "streamHealth" },
  { prefix: "/api/share-pages", flag: "creatorGrowth" },
  { prefix: "/api/analytics", flag: "audienceAnalytics" },
  { prefix: "/api/billing", flag: "billing" },
  { prefix: "/api/teams", flag: "teamWorkspaces" },
  { prefix: "/api/webinars", flag: "privateWebinars" },
]

function matchesRoute(pathname: string, prefix: string, exact = false): boolean {
  if (exact) return pathname === prefix
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  for (const route of GATED_API_ROUTES) {
    if (matchesRoute(pathname, route.prefix, route.exact) && !features[route.flag]) {
      return NextResponse.json({ error: "Not Found" }, { status: 404 })
    }
  }

  for (const route of GATED_PAGE_ROUTES) {
    if (matchesRoute(pathname, route.prefix) && !features[route.flag]) {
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
    "/api/oauth/youtube",
    "/api/schedule/:path*",
    "/api/download/:path*",
    "/api/videos/:path*",
    "/playlists/:path*",
    "/api/playlists/:path*",
    "/obs-relay/:path*",
    "/api/ingest/:path*",
    "/destinations/:path*",
    "/api/destinations/:path*",
    "/recordings/:path*",
    "/api/recordings/:path*",
    "/chat/:path*",
    "/api/chat/:path*",
    "/overlays/:path*",
    "/api/overlays/:path*",
    "/health/:path*",
    "/api/telemetry/:path*",
    "/growth/:path*",
    "/watch/:path*",
    "/api/share-pages/:path*",
    "/analytics/:path*",
    "/api/analytics/:path*",
    "/billing/:path*",
    "/api/billing/:path*",
    "/clips/:path*",
    "/team/:path*",
    "/api/teams/:path*",
    "/webinars/:path*",
    "/api/webinars/:path*",
  ],
}
