"use client"

import { useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { CheckCircle2, Sparkles } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { features } from "@/lib/features"
import { cn } from "@/lib/utils"

type Currency = "INR" | "USD"

interface PricingTier {
  name: string
  inrPrice: string
  usdPrice: string
  period: string
  description: string
  cta: string
  href: string
  featured: boolean
  isPaid: boolean
  badge?: string
  features: string[]
}

const allTiers: PricingTier[] = [
  {
    name: "Free",
    inrPrice: "₹0",
    usdPrice: "$0",
    period: "/mo",
    description:
      "Try 24/7 cloud streaming to YouTube with 10 free broadcast hours included per channel.",
    cta: "Start Free",
    href: "/signup",
    featured: !features.paidPlans,
    isPaid: false,
    badge: !features.paidPlans ? "Open Beta" : undefined,
    features: [
      "10 hours free cloud streaming trial",
      "1 active YouTube Live channel",
      "Cloud video library & Browser Studio",
      "Encrypted stream key protection",
      "One-click YouTube channel sync",
    ],
  },
  {
    name: "Creator",
    inrPrice: "₹1,499",
    usdPrice: "$19",
    period: "/mo",
    description:
      "For creators running continuous 24/7 ambient, music, study, or scheduled rerun channels.",
    cta: "Get Creator",
    href: "/signup",
    featured: true,
    isPaid: true,
    badge: "Most Popular",
    features: [
      "Full HD 1080p 24/7 cloud streaming (up to 750 hrs/mo)",
      "24/7 cloud playlists & continuous loop channels",
      "Automated stream scheduling (hands-free start & stop)",
      "Brand Kits & live overlays (logo, lower-thirds, ticker)",
      "Live stream health monitoring & auto-recovery",
      "Shareable countdown pages without PermaRelay branding",
    ],
  },
  {
    name: "Pro Studio",
    inrPrice: "₹3,999",
    usdPrice: "$49",
    period: "/mo",
    description:
      "High-capacity cloud studio for agencies, radio networks, and multi-channel creators.",
    cta: "Get Pro Studio",
    href: "/signup",
    featured: false,
    isPaid: true,
    features: [
      "Multiple concurrent 24/7 cloud channels",
      "Expanded cloud video library & storage quota",
      "Reusable Brand Kits, logo watermarks & countdowns",
      "Browser Studio recordings saved straight to cloud library",
      "Real-time broadcast health telemetry & alerts",
      "Priority email support (24h response SLA)",
    ],
  },
]

const visibleTiers = allTiers.filter((tier) => !tier.isPaid || features.paidPlans)

const faqs = [
  {
    title: "Does my computer need to stay on?",
    description:
      "No. PermaRelay broadcasts directly from the cloud, so your YouTube stream stays live 24/7 even when your computer is asleep or turned off.",
  },
  {
    title: "Can I cancel or request a refund?",
    description:
      "Yes. You can cancel your monthly subscription anytime before renewal — access continues through the current cycle. See our Refund & Cancellation Policy for full eligibility.",
  },
  {
    title: "How is my YouTube stream key protected?",
    description:
      "Your stream key is encrypted on the server before storage, hidden in your dashboard, and used solely to connect your live broadcast to YouTube.",
  },
]

function PricingContent({ isSignedIn }: { isSignedIn: boolean }) {
  const [currency, setCurrency] = useState<Currency>("INR")
  const singleTier = visibleTiers.length === 1

  return (
    <div className="space-y-12">
      <div className="mx-auto max-w-2xl text-center">
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 font-mono text-[11px] text-muted-foreground">
          <Sparkles className="h-3 w-3 text-primary" />
          {singleTier ? "Open Beta Access" : "Transparent Monthly Plans"}
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl text-balance">
          {singleTier
            ? "Free cloud streaming during open beta"
            : "Simple pricing for 24/7 cloud streaming"}
        </h1>
        <p className="mt-3 text-sm text-muted-foreground sm:text-base">
          {singleTier
            ? "Upload your videos, connect your YouTube stream key, and broadcast 24/7 from the cloud — no computer required."
            : "Start free with 10 cloud broadcast hours, then upgrade to Creator or Pro Studio as your channel grows. Cancel anytime."}
        </p>

        {!singleTier && (
          <div className="mt-6 inline-flex items-center rounded-lg border border-border bg-card p-1">
            <button
              type="button"
              onClick={() => setCurrency("INR")}
              className={cn(
                "rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors",
                currency === "INR"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              INR (₹)
            </button>
            <button
              type="button"
              onClick={() => setCurrency("USD")}
              className={cn(
                "rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors",
                currency === "USD"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              USD ($)
            </button>
          </div>
        )}
      </div>

      <div
        className={cn(
          "grid gap-6",
          singleTier ? "mx-auto max-w-md grid-cols-1" : "md:grid-cols-3",
        )}
      >
        {visibleTiers.map((tier) => {
          const primaryPrice = currency === "INR" ? tier.inrPrice : tier.usdPrice
          const secondaryPrice = currency === "INR" ? tier.usdPrice : tier.inrPrice
          return (
            <div
              key={tier.name}
              className={cn(
                "relative flex flex-col rounded-2xl border bg-card p-6 transition-colors",
                tier.featured
                  ? "border-primary/60 shadow-[0_0_0_1px_rgba(244,63,94,0.2)]"
                  : "border-border hover:border-border/80",
              )}
            >
              {tier.badge && (
                <Badge className="absolute -top-2.5 right-5 bg-primary text-primary-foreground text-[10px] font-mono uppercase tracking-wider">
                  {tier.badge}
                </Badge>
              )}

              <div className="space-y-2">
                <h2 className="text-base font-semibold text-foreground">{tier.name}</h2>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-3xl font-semibold tabular-nums text-foreground">
                    {primaryPrice}
                  </span>
                  <span className="text-xs text-muted-foreground">{tier.period}</span>
                  {tier.isPaid && (
                    <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                      ({secondaryPrice}/mo)
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{tier.description}</p>
              </div>

              <ul className="my-6 flex-1 space-y-2.5 border-t border-border pt-6">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5 text-sm">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="text-muted-foreground">{feature}</span>
                  </li>
                ))}
              </ul>

              <Button
                asChild
                className="w-full"
                variant={tier.featured ? "default" : "outline"}
              >
                <Link
                  href={
                    isSignedIn
                      ? tier.isPaid
                        ? "/billing"
                        : "/video-library"
                      : tier.href
                  }
                >
                  {tier.cta}
                </Link>
              </Button>
            </div>
          )
        })}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        All paid plans renew monthly and can be canceled anytime. Review our{" "}
        <Link href="/refund-policy" className="text-foreground underline underline-offset-4 hover:text-primary">
          Refund &amp; Cancellation Policy
        </Link>{" "}
        and{" "}
        <Link href="/terms" className="text-foreground underline underline-offset-4 hover:text-primary">
          Terms of Service
        </Link>
        , or{" "}
        <Link href="/contact" className="text-foreground underline underline-offset-4 hover:text-primary">
          contact support
        </Link>{" "}
        for custom studio plans.
      </p>

      <div className="grid gap-4 md:grid-cols-3">
        {faqs.map((faq) => (
          <div key={faq.title} className="rounded-xl border border-border bg-card/70 p-5">
            <h3 className="text-sm font-semibold text-foreground">{faq.title}</h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">{faq.description}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function PricingPage() {
  const { data: session } = useSession()
  const isSignedIn = Boolean(session?.user)

  if (isSignedIn) {
    return (
      <AppShell
        title="Plans & Pricing"
        description="Compare PermaRelay monthly cloud streaming plans in INR and USD."
      >
        <PricingContent isSignedIn />
      </AppShell>
    )
  }

  return (
    <div className="min-h-screen bg-background studio-glow flex flex-col">
      <Navigation />
      <main className="mx-auto max-w-6xl flex-1 px-4 py-14 sm:px-6 animate-fade-in">
        <PricingContent isSignedIn={false} />
      </main>
      <footer className="border-t border-border bg-sidebar py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <BrandLogo />
          <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
            <Link href="/pricing" className="text-foreground font-medium transition-colors">
              Pricing
            </Link>
            <Link href="/privacy" className="hover:text-foreground transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-foreground transition-colors">
              Terms of Service
            </Link>
            <Link href="/refund-policy" className="hover:text-foreground transition-colors">
              Refund Policy
            </Link>
            <Link href="/contact" className="hover:text-foreground transition-colors">
              Contact
            </Link>
          </div>
          <p className="text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} PermaRelay. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  )
}
