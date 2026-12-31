"use client"

import Link from "next/link"
import { useSession } from "next-auth/react"
import { CheckCircle2, Sparkles } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { Navigation } from "@/components/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { features } from "@/lib/features"
import { cn } from "@/lib/utils"

interface PricingTier {
  name: string
  price: string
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
    name: "Free Beta",
    price: "$0",
    period: "/mo",
    description: "Stream pre-recorded videos 24/7 to YouTube directly from the cloud.",
    cta: "Start Free",
    href: "/signup",
    featured: !features.paidPlans,
    isPaid: false,
    badge: !features.paidPlans ? "Open Beta" : undefined,
    features: [
      "1 active 24/7 YouTube channel",
      "Cloud video library uploads",
      "Continuous single-video looping",
      "Secure stream key protection",
    ],
  },
  {
    name: "Creator",
    price: "$19",
    period: "/mo",
    description: "For growing channels running continuous ambient, music, or rerun streams.",
    cta: "Get Creator",
    href: "/signup",
    featured: true,
    isPaid: true,
    badge: "Most Popular",
    features: [
      "Full HD 1080p 24/7 live streaming",
      "Expanded cloud video library",
      "Scheduled broadcasts (auto start & stop)",
      "Automatic stream recovery",
      "Stream status & email alerts",
    ],
  },
  {
    name: "Pro Studio",
    price: "$49",
    period: "/mo",
    description: "Multi-channel power for agencies, radio networks, and full-time creators.",
    cta: "Contact Sales",
    href: "/signup",
    featured: false,
    isPaid: true,
    features: [
      "Multiple 24/7 channels at once",
      "Multi-platform streaming",
      "Playlist looping & live video switching",
      "Live stream health monitoring",
      "Priority creator support",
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
    title: "Is PermaRelay free to use right now?",
    description:
      "Yes. PermaRelay is currently in open beta — you can upload your videos and start streaming 24/7 to YouTube for free today.",
  },
  {
    title: "How is my YouTube stream key protected?",
    description:
      "Your stream key is encrypted before it is saved, hidden in your dashboard, and used solely to connect your live broadcast to YouTube.",
  },
]

function PricingContent() {
  const singleTier = visibleTiers.length === 1

  return (
    <div className="space-y-12">
      <div className="mx-auto max-w-2xl text-center">
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 font-mono text-[11px] text-muted-foreground">
          <Sparkles className="h-3 w-3 text-primary" />
          {singleTier ? "Open Beta Access" : "Simple Cloud Pricing"}
        </div>
        <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl text-balance">
          {singleTier
            ? "Free cloud streaming during open beta"
            : "Plans that scale with your broadcast hours"}
        </h2>
        <p className="mt-3 text-sm text-muted-foreground sm:text-base">
          {singleTier
            ? "Upload your videos, connect your YouTube stream key, and broadcast 24/7 from the cloud — no computer required."
            : "Predictable pricing for always-on cloud streaming — no expensive hardware, no home internet limits, and no surprises."}
        </p>
      </div>

      <div
        className={cn(
          "grid gap-6",
          singleTier ? "mx-auto max-w-md grid-cols-1" : "md:grid-cols-3",
        )}
      >
        {visibleTiers.map((tier) => (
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
              <h3 className="text-base font-semibold text-foreground">{tier.name}</h3>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-3xl font-semibold tabular-nums text-foreground">
                  {tier.price}
                </span>
                <span className="text-xs text-muted-foreground">{tier.period}</span>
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
              <Link href={tier.href}>{tier.cta}</Link>
            </Button>
          </div>
        ))}
      </div>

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

  if (session?.user) {
    return (
      <AppShell
        title="Plans & Pricing"
        description={
          features.paidPlans
            ? "Compare cloud streaming plans and upcoming Pro features."
            : "Your current Free Beta cloud streaming plan."
        }
      >
        <PricingContent />
      </AppShell>
    )
  }

  return (
    <div className="min-h-screen bg-background studio-glow">
      <Navigation />
      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 animate-fade-in">
        <PricingContent />
      </main>
    </div>
  )
}
