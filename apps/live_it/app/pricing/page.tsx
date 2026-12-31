"use client"

import Link from "next/link"
import { useSession } from "next-auth/react"
import { CheckCircle2, Sparkles } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { Navigation } from "@/components/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const tiers = [
  {
    name: "Free Beta",
    price: "$0",
    period: "/mo",
    description: "Test 24/7 cloud YouTube streaming with your own videos.",
    cta: "Start Free",
    href: "/signup",
    featured: false,
    features: [
      "1 active YouTube RTMP channel",
      "Direct S3 video uploads",
      "Single-video infinite looping",
      "Encrypted stream key storage",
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
    badge: "Most Popular",
    features: [
      "1080p 24/7 cloud streaming",
      "Expanded S3 media storage",
      "Scheduled start & stop windows",
      "Priority worker restart recovery",
      "Email & status notifications",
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
    features: [
      "Multiple concurrent 24/7 channels",
      "Multi-destination RTMP fan-out",
      "Playlist looping & live swapping",
      "Dedicated ingest observability",
      "Priority engineering support",
    ],
  },
]

const faqs = [
  {
    title: "Does my computer need to stay on?",
    description:
      "No. LiveIt runs FFmpeg broadcasting on cloud workers, so your YouTube stream stays live even when your laptop is asleep or offline.",
  },
  {
    title: "Are billing tiers enforced yet?",
    description:
      "LiveIt is currently in open beta while we finalize cloud billing and plan quotas. You can test the core library-to-YouTube workflow today.",
  },
  {
    title: "How is my YouTube stream key protected?",
    description:
      "Stream keys are encrypted before being saved in PostgreSQL, masked inside the dashboard, and only decrypted inside the broadcast pipeline.",
  },
]

function PricingContent() {
  return (
    <div className="space-y-12">
      <div className="mx-auto max-w-2xl text-center">
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 font-mono text-[11px] text-muted-foreground">
          <Sparkles className="h-3 w-3 text-primary" />
          Simple Cloud Pricing
        </div>
        <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl text-balance">
          Plans that scale with your broadcast hours
        </h2>
        <p className="mt-3 text-sm text-muted-foreground sm:text-base">
          Predictable pricing for always-on cloud streaming — no surprise GPU bills or home bandwidth limits.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {tiers.map((tier) => (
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
        description="Compare cloud streaming plans and upcoming Pro features."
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
