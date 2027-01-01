import type { Metadata } from "next"
import { isStaging } from "@/lib/features"

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://permarelay.co.in"
).replace(/\/$/, "")

export const SITE_NAME = "PermaRelay"
export const SITE_TITLE = "PermaRelay — 24/7 Cloud Live Streaming, Studio & Overlays for YouTube"
export const SITE_DESCRIPTION =
  "Run 24/7 cloud playlists, record in the Browser Studio, apply Brand Kits and live overlays, schedule hands-free YouTube broadcasts, monitor stream health, and share countdown reminder pages."

export const SITE_KEYWORDS = [
  "24/7 YouTube live streaming",
  "cloud playlists and loop channels",
  "browser streaming studio",
  "live stream overlays and brand kits",
  "scheduled live broadcasts",
  "live stream health monitoring",
  "auto-recovery cloud streaming",
  "shareable stream countdown pages",
  "viewer email reminders",
  "PermaRelay",
]

export function absoluteUrl(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`
  return normalized === "/" ? SITE_URL : `${SITE_URL}${normalized}`
}

export function getRobotsMetadata(): Metadata["robots"] {
  if (isStaging) {
    return {
      index: false,
      follow: false,
      nocache: true,
      googleBot: {
        index: false,
        follow: false,
        noimageindex: true,
      },
    }
  }

  return {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  }
}

interface BuildPageMetadataOptions {
  title: Metadata["title"]
  description?: string
  path?: string
  noIndex?: boolean
}

export function buildPageMetadata({
  title,
  description = SITE_DESCRIPTION,
  path = "/",
  noIndex = false,
}: BuildPageMetadataOptions): Metadata {
  const canonical = path.startsWith("/") ? path : `/${path}`
  const resolvedTitle =
    typeof title === "string"
      ? `${title} | ${SITE_NAME}`
      : title && typeof title === "object" && "absolute" in title
        ? title.absolute
        : SITE_TITLE

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    openGraph: {
      type: "website",
      locale: "en_US",
      url: absoluteUrl(canonical),
      siteName: SITE_NAME,
      title: resolvedTitle,
      description,
    },
    twitter: {
      card: "summary_large_image",
      title: resolvedTitle,
      description,
    },
    ...(noIndex
      ? {
          robots: {
            index: false,
            follow: false,
          },
        }
      : {}),
  }
}
