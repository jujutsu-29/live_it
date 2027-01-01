import type { MetadataRoute } from "next"
import { isStaging } from "@/lib/features"
import { SITE_URL } from "@/lib/seo"

export default function robots(): MetadataRoute.Robots {
  if (isStaging) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    }
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/dashboard",
        "/video-library",
        "/profile",
        "/settings",
        "/studio",
        "/schedule",
        "/overlays",
        "/playlists",
        "/health",
        "/growth",
        "/youtube-links",
        "/videoList",
        "/signin",
        "/signup",
        "/login",
        "/forgot-password",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
