import type { Metadata } from "next"
import { isStaging } from "@/lib/features"

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://permarelay.co.in"
).replace(/\/$/, "")

export const SITE_NAME = "PermaRelay"
export const SITE_TITLE = "PermaRelay — 24/7 Cloud Live Streaming for YouTube"
export const SITE_DESCRIPTION =
  "Upload pre-recorded videos and broadcast 24/7 to YouTube from the cloud. No local computer required — always-on cloud live streaming for creators."

export const SITE_KEYWORDS = [
  "24/7 YouTube live streaming",
  "cloud live streaming",
  "stream pre-recorded video live",
  "YouTube 24/7 stream",
  "loop video on YouTube live",
  "always-on YouTube broadcast",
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
