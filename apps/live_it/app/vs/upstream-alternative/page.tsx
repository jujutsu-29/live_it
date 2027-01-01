import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Minus,
  Radio,
  Scale,
  Sparkles,
} from "lucide-react"
import { BetaCtaLink } from "@/components/beta-cta-link"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { absoluteUrl, buildPageMetadata } from "@/lib/seo"

const PAGE_PATH = "/vs/upstream-alternative"
const PAGE_URL = absoluteUrl(PAGE_PATH)

export const metadata: Metadata = buildPageMetadata({
  title: "PermaRelay vs Upstream — 24/7 Cloud YouTube Streaming Alternative",
  description:
    "An honest side-by-side comparison of PermaRelay and Upstream for 24/7 YouTube cloud live streaming. Explore PermaRelay's 10 free trial hours, ₹1,499/mo ($19/mo) Creator pricing, Browser Studio, Brand Kits, and countdown pages.",
  path: PAGE_PATH,
})

interface ComparisonRow {
  feature: string
  permarelay: string
  upstream: string
  highlight?: boolean
}

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    feature: "Free trial hours",
    permarelay: "10 free streaming hours to test your full workflow",
    upstream: "Check Upstream's current website for trial terms",
    highlight: true,
  },
  {
    feature: "Creator plan pricing",
    permarelay: "Transparent ₹1,499/mo ($19/mo)",
    upstream: "Varies by tier — confirm current pricing with Upstream",
    highlight: true,
  },
  {
    feature: "Browser Studio (no PC required)",
    permarelay: "Included — upload, queue, and go live from any browser",
    upstream: "Cloud-based browser workflow",
  },
  {
    feature: "24/7 cloud playlists & loops",
    permarelay: "Included — single-video loops and multi-video playlists",
    upstream: "Supported for continuous cloud streaming",
  },
  {
    feature: "YouTube channel sync",
    permarelay: "Google OAuth sync or encrypted stream key",
    upstream: "RTMP / channel connection supported",
  },
  {
    feature: "Brand Kits & live overlays",
    permarelay: "Built-in Brand Kits and reusable live overlays",
    upstream: "Check current plan details for overlay tools",
    highlight: true,
  },
  {
    feature: "Shareable countdown pages",
    permarelay: "Included — let viewers subscribe to email reminders",
    upstream: "Check current plan details for audience reminder pages",
    highlight: true,
  },
  {
    feature: "Automated scheduling",
    permarelay: "Schedule automatic start and stop broadcast windows",
    upstream: "Scheduling availability varies by plan",
  },
  {
    feature: "Stream health & auto-recovery",
    permarelay: "Continuous monitoring with automatic reconnection",
    upstream: "Managed cloud uptime monitoring",
  },
]

const WHY_PERMARELAY = [
  {
    title: "Predictable Creator pricing",
    description:
      "PermaRelay keeps pricing straightforward at ₹1,499/mo ($19/mo) for the Creator plan, with 10 free trial hours so you can verify everything on your own channel first.",
  },
  {
    title: "Everything in one Browser Studio",
    description:
      "Upload prerecorded videos, arrange 24/7 cloud playlists, sync your YouTube channel, and apply Brand Kits & live overlays without juggling extra tools.",
  },
  {
    title: "Built to grow your live audience",
    description:
      "Shareable countdown pages with viewer email reminders help turn scheduled broadcasts into real launch moments instead of silent starts.",
  },
] as const

const WHEN_UPSTREAM_FITS = [
  "You already have established workflows and templates set up inside Upstream and prefer not to migrate.",
  "You specifically need an Upstream-only feature or integration tied to your existing team process.",
  "You are comparing multiple cloud broadcasters before committing to a single studio.",
] as const

const FAQS = [
  {
    question: "How is PermaRelay different from Upstream?",
    answer:
      "Both PermaRelay and Upstream help creators run 24/7 live streams from the cloud without keeping a PC on. PermaRelay focuses on a simple, all-in-one Browser Studio with transparent ₹1,499/mo ($19/mo) Creator pricing, 10 free trial hours, built-in Brand Kits and live overlays, and shareable countdown pages with viewer email reminders.",
  },
  {
    question: "Can I try PermaRelay before switching from Upstream?",
    answer:
      "Yes. You get 10 free trial hours on PermaRelay to upload your videos, test YouTube channel sync, build a 24/7 playlist, and verify stream stability before deciding to move a channel over.",
  },
  {
    question: "Does PermaRelay require me to leave my computer running?",
    answer:
      "No. All playlists, scheduled broadcasts, and 24/7 loops run directly from PermaRelay's cloud studio. You can shut down your laptop or phone as soon as your broadcast is live or scheduled.",
  },
  {
    question: "Are Upstream's features or prices guaranteed to match this table?",
    answer:
      "No — cloud streaming platforms update plans frequently. We avoid making unverified claims about competitors, so we encourage checking Upstream's official website directly for their latest pricing and feature availability.",
  },
] as const

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  url: PAGE_URL,
  mainEntity: FAQS.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: faq.answer,
    },
  })),
}

export default function UpstreamAlternativePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      <Navigation />

      <main>
        {/* Hero Band */}
        <section className="relative overflow-hidden border-b border-border studio-glow">
          <div className="pointer-events-none absolute inset-0 studio-grid opacity-60" />
          <div className="relative mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
            <Link
              href="/"
              className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>

            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card/80 px-3 py-1 font-mono text-[11px] font-medium text-rose-400 backdrop-blur-sm">
              <Scale className="h-3.5 w-3.5 text-rose-400" />
              <span>Honest Comparison • Cloud YouTube Streaming</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.1] text-balance">
              PermaRelay vs Upstream — 24/7 Cloud YouTube Streaming Alternative
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Looking for an Upstream alternative that keeps 24/7 YouTube streaming simple,
              transparent, and creator-friendly? Here is an honest look at how PermaRelay compares
              so you can pick the right cloud studio for your channel.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <BetaCtaLink
                href="/signup"
                rel="nofollow"
                event="creator_start_click"
                location="vs_upstream_hero"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Radio className="h-4 w-4" />
                Try PermaRelay Free (10 Hours)
                <ArrowRight className="h-4 w-4" />
              </BetaCtaLink>
              <Link
                href="/pricing"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-card px-5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
              >
                View Creator Pricing
              </Link>
            </div>
          </div>
        </section>

        {/* Comparison Table */}
        <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="mb-8">
            <p className="font-mono text-xs uppercase tracking-wider text-rose-400">
              Side-by-Side Overview
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Feature &amp; pricing comparison
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              PermaRelay details reflect our current studio offering. Because third-party plans
              change often, confirm Upstream&apos;s exact tier limits on their official site.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50">
                  <th className="px-5 py-4 font-semibold text-foreground">Capability</th>
                  <th className="px-5 py-4 font-semibold text-rose-400">PermaRelay</th>
                  <th className="px-5 py-4 font-semibold text-foreground">Upstream</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {COMPARISON_ROWS.map((row) => (
                  <tr
                    key={row.feature}
                    className={row.highlight ? "bg-rose-500/[0.03]" : undefined}
                  >
                    <td className="px-5 py-4 font-medium text-foreground">{row.feature}</td>
                    <td className="px-5 py-4 text-muted-foreground">
                      <span className="inline-flex items-start gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                        <span>{row.permarelay}</span>
                      </span>
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">
                      <span className="inline-flex items-start gap-2">
                        <Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        <span>{row.upstream}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Why Creators Choose PermaRelay vs When Upstream Fits */}
        <section className="border-y border-border bg-card/30">
          <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-rose-400" />
                  <h2 className="text-xl font-semibold text-foreground">
                    Why creators choose PermaRelay
                  </h2>
                </div>
                <div className="mt-6 space-y-5">
                  {WHY_PERMARELAY.map((item) => (
                    <div key={item.title}>
                      <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
                <div className="flex items-center gap-2">
                  <Compass className="h-5 w-5 text-muted-foreground" />
                  <h2 className="text-xl font-semibold text-foreground">
                    When Upstream may still be a good fit
                  </h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  Every creator channel has different priorities. Staying with Upstream can make
                  sense if:
                </p>
                <ul className="mt-5 space-y-3">
                  {WHEN_UPSTREAM_FITS.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-6 text-xs leading-relaxed text-muted-foreground">
                  Note: PermaRelay is an independent product and is not affiliated with, endorsed
                  by, or sponsored by Upstream.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="mb-8">
            <p className="font-mono text-xs uppercase tracking-wider text-rose-400">FAQ</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Switching questions, answered
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {FAQS.map((faq) => (
              <article key={faq.question} className="rounded-2xl border border-border bg-card p-6">
                <h3 className="text-base font-semibold text-foreground">{faq.question}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{faq.answer}</p>
              </article>
            ))}
          </div>
        </section>

        {/* CTA & Cross-Links */}
        <section className="border-t border-border bg-card/30">
          <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="rounded-2xl border border-border bg-card p-8 text-center sm:p-10">
              <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Test PermaRelay with 10 free trial hours
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Experience the Browser Studio, Brand Kits, live overlays, and shareable countdown
                pages risk-free. Creator pricing is ₹1,499/mo ($19/mo) when you scale.
              </p>
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                <BetaCtaLink
                  href="/signup"
                  rel="nofollow"
                  event="creator_start_click"
                  location="vs_upstream_bottom_cta"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
                >
                  Start Free Trial
                  <ArrowRight className="h-4 w-4" />
                </BetaCtaLink>
                <Link
                  href="/pricing"
                  className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background px-5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  See Pricing
                </Link>
              </div>
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-2">
              <Link
                href="/guides/stream-24-7-youtube-without-pc"
                className="group rounded-2xl border border-border bg-card p-5 transition-colors hover:border-rose-400/50"
              >
                <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                  Step-by-Step Guide
                </p>
                <p className="mt-1.5 text-base font-semibold text-foreground group-hover:text-rose-400 transition-colors">
                  How to Stream 24/7 on YouTube Without a PC →
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Walk through uploads, channel sync, playlists, scheduling, and auto-recovery.
                </p>
              </Link>
              <Link
                href="/vs/gyre-alternative"
                className="group rounded-2xl border border-border bg-card p-5 transition-colors hover:border-rose-400/50"
              >
                <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                  Comparison
                </p>
                <p className="mt-1.5 text-base font-semibold text-foreground group-hover:text-rose-400 transition-colors">
                  PermaRelay vs Gyre →
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Compare PermaRelay and Gyre for simple 24/7 YouTube loop and playlist streaming.
                </p>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-sidebar py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <BrandLogo />
          <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
            <Link
              href="/guides/stream-24-7-youtube-without-pc"
              className="hover:text-foreground transition-colors"
            >
              24/7 Guide
            </Link>
            <Link
              href="/vs/upstream-alternative"
              className="font-medium text-foreground transition-colors"
            >
              vs Upstream
            </Link>
            <Link
              href="/vs/gyre-alternative"
              className="hover:text-foreground transition-colors"
            >
              vs Gyre
            </Link>
            <Link href="/pricing" className="hover:text-foreground transition-colors">
              Pricing
            </Link>
            <Link href="/privacy" className="hover:text-foreground transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-foreground transition-colors">
              Terms of Service
            </Link>
            <Link href="/signin" className="hover:text-foreground transition-colors">
              Sign In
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
