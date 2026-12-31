import type React from "react"
import type { Metadata } from "next"
import { SITE_NAME, SITE_URL, buildPageMetadata } from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: "Pricing",
  description:
    "Start 24/7 cloud live streaming to YouTube for free during PermaRelay Open Beta. Upload pre-recorded videos and stream continuously with no computer required.",
  path: "/pricing",
})

const pricingStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Product",
      name: `${SITE_NAME} Cloud Live Streaming`,
      description:
        "24/7 cloud live streaming platform for broadcasting pre-recorded videos continuously to YouTube.",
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
            text: "No. PermaRelay broadcasts directly from the cloud, so your YouTube stream stays live 24/7 even when your computer is asleep or turned off.",
          },
        },
        {
          "@type": "Question",
          name: "Is PermaRelay free to use right now?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. PermaRelay is currently in open beta — you can upload your videos and start streaming 24/7 to YouTube for free today.",
          },
        },
        {
          "@type": "Question",
          name: "How is my YouTube stream key protected?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Your stream key is encrypted before it is saved, hidden in your dashboard, and used solely to connect your live broadcast to YouTube.",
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
