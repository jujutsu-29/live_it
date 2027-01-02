import type React from "react"
import type { Metadata } from "next"
import { SITE_NAME, SITE_URL, buildPageMetadata } from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: "Pricing",
  description:
    "Start 24/7 cloud live streaming to YouTube, Twitch, Kick, and custom RTMP for free with PermaRelay. Upload pre-recorded videos and stream continuously with no computer required.",
  path: "/pricing",
})

const pricingStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Product",
      name: `${SITE_NAME} Cloud Live Streaming`,
      description:
        "24/7 cloud live streaming platform for broadcasting pre-recorded videos continuously to YouTube, Twitch, Kick, Facebook, LinkedIn, and custom RTMP.",
      brand: {
        "@type": "Brand",
        name: SITE_NAME,
      },
      offers: {
        "@type": "Offer",
        name: "Free Beta",
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/pricing`,
      },
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Does my computer need to stay on?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. PermaRelay broadcasts directly from the cloud, so your stream stays live 24/7 across YouTube, Twitch, Kick, and custom RTMP even when your computer is asleep or turned off.",
          },
        },
        {
          "@type": "Question",
          name: "Is PermaRelay free to use right now?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. You can get started for free and stream 24/7 to YouTube, Twitch, Kick, or custom RTMP destinations today.",
          },
        },
        {
          "@type": "Question",
          name: "How are my stream keys protected?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Your stream keys are encrypted before they are saved, hidden in your dashboard, and used solely to connect your live broadcasts to your chosen destinations.",
          },
        },
      ],
    },
  ],
}

export default function PricingLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingStructuredData) }}
      />
      {children}
    </>
  )
}
