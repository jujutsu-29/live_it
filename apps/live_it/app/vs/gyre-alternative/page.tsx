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

const PAGE_PATH = "/vs/gyre-alternative"
const PAGE_URL = absoluteUrl(PAGE_PATH)

export const metadata: Metadata = buildPageMetadata({
  title: "PermaRelay vs Gyre — Simple 24/7 YouTube Loop & Playlist Studio",
  description:
    "Compare PermaRelay and Gyre for running 24/7 YouTube loops and playlists from the cloud. See PermaRelay's 10 free trial hours, ₹1,499/mo ($19/mo) Creator pricing, Browser Studio, Brand Kits, and countdown pages.",
  path: PAGE_PATH,
})

interface ComparisonRow {
  feature: string
  permarelay: string
  gyre: string
  highlight?: boolean
}

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    feature: "Free trial hours",
    permarelay: "10 free streaming hours to test on your own channel",
    gyre: "Check Gyre's current website for trial details",
    highlight: true,
  },
  {
    feature: "Creator plan pricing",
    permarelay: "Transparent ₹1,499/mo ($19/mo)",
    gyre: "Varies by plan — verify current rates with Gyre",
    highlight: true,
  },
  {
    feature: "24/7 cloud loops & playlists",
    permarelay: "Included — queue videos and loop continuously in the cloud",
    gyre: "Focused on continuous prerecorded cloud streaming",
  },
  {
    feature: "Browser Studio workflow",
    permarelay: "Upload, schedule, brand, and go live from one web app",
    gyre: "Web-based cloud streaming dashboard",
  },
  {
    feature: "YouTube channel sync",
    permarelay: "Google OAuth sync or encrypted stream key",
    gyre: "YouTube stream connection supported",
  },
  {
    feature: "Brand Kits & live overlays",
    permarelay: "Built-in Brand Kits and reusable live overlays",
    gyre: "Check current plan details for branding tools",
    highlight: true,
  },
  {
    feature: "Shareable countdown pages",
    permarelay: "Included — capture viewer email reminders before launch",
    gyre: "Check current plan details for reminder pages",
    highlight: true,
  },
  {
    feature: "Automated scheduling",
    permarelay: "Auto start and stop broadcasts on your calendar",
    gyre: "Scheduling availability varies by plan",
  },
  {
    feature: "Stream health & auto-recovery",
    permarelay: "Continuous health checks with automatic reconnection",
    gyre: "Cloud stream management included",
  },
]

const WHY_PERMARELAY = [
  {
    title: "Built for solo creators and small teams",
    description:
      "PermaRelay keeps setup clean and fast: upload your videos, connect YouTube, arrange a 24/7 playlist, and go live in minutes without heavy configuration.",
  },
  {
    title: "Transparent Creator pricing & free trial",
    description:
      "Start with 10 free trial hours, then stay predictable with ₹1,499/mo ($19/mo) Creator pricing — easy to budget whether you stream from India or globally.",
  },
  {
    title: "Brand Kits, overlays, and audience reminders",
    description:
      "Go beyond basic looping with reusable Brand Kits, clean live overlays, and shareable countdown pages that let viewers opt in to email reminders.",
  },
] as const

const WHEN_GYRE_FITS = [
  "Your channel already runs smoothly inside Gyre and switching would disrupt an active revenue stream.",
  "Your team relies on specific Gyre workflows or account setups that you prefer to keep unchanged.",
  "You are evaluating multiple cloud loop tools to see which dashboard feels best for your day-to-day routine.",
] as const

const FAQS = [
  {
    question: "Why consider PermaRelay as a Gyre alternative?",
    answer:
      "PermaRelay offers a streamlined Browser Studio built specifically for 24/7 YouTube loops and playlists, pairing transparent ₹1,499/mo ($19/mo) Creator pricing and 10 free trial hours with built-in Brand Kits, live overlays, automated scheduling, and shareable countdown pages.",
  },
  {
    question: "Do I need any desktop software to use PermaRelay?",
    answer:
      "No. Everything runs in your browser and broadcasts directly from the cloud. You can close your laptop and still keep your YouTube channel live 24/7.",
  },
  {
    question: "Can I test a playlist on PermaRelay before committing?",
    answer:
      "Yes. New accounts get 10 free trial hours so you can upload prerecorded videos, connect your YouTube channel, preview your overlays, and confirm stream stability before upgrading.",
  },
  {
    question: "How accurate is the competitor information on this page?",
    answer:
      "We intentionally avoid making unverified claims about Gyre's exact pricing or tier limits because SaaS plans change regularly. Always check Gyre's official website for their most up-to-date details.",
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

export default function GyreAlternativePage() {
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
              <span>Honest Comparison • 24/7 Loop &amp; Playlist Studio</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.1] text-balance">
              PermaRelay vs Gyre — Simple 24/7 YouTube Loop &amp; Playlist Studio
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Comparing Gyre alternatives for always-on YouTube live streams? Here is a clear,
              no-hype breakdown of how PermaRelay approaches 24/7 cloud loops, playlists, branding,
              and transparent pricing.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <BetaCtaLink
                href="/signup"
                rel="nofollow"
                event="creator_start_click"
                location="vs_gyre_hero"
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
              PermaRelay details reflect our current studio offering. Please verify Gyre&apos;s
              latest plan inclusions and pricing directly on their official website.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50">
                  <th className="px-5 py-4 font-semibold text-foreground">Capability</th>
                  <th className="px-5 py-4 font-semibold text-rose-400">PermaRelay</th>
                  <th className="px-5 py-4 font-semibold text-foreground">Gyre</th>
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
                        <span>{row.gyre}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Why Creators Choose PermaRelay vs When Gyre Fits */}
        <section className="border-y border-border bg-card/30">
          <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-rose-400" />
                  <h2 className="text-xl font-semibold text-foreground">
                    Why creators pick PermaRelay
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
                    When Gyre may be the right choice
                  </h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  We believe in transparent comparisons. Gyre can remain a great fit if:
                </p>
                <ul className="mt-5 space-y-3">
                  {WHEN_GYRE_FITS.map((point) => (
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
                  by, or sponsored by Gyre.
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
              Frequently asked questions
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
                Launch your first 24/7 loop with 10 free trial hours
              </h2>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Build playlists, apply Brand Kits and live overlays, and share countdown reminder
                pages right from your browser. Creator pricing is ₹1,499/mo ($19/mo).
              </p>
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                <BetaCtaLink
                  href="/signup"
                  rel="nofollow"
                  event="creator_start_click"
                  location="vs_gyre_bottom_cta"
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
                  Learn how to run cloud playlists, schedules, overlays, and auto-recovery.
                </p>
              </Link>
              <Link
                href="/vs/upstream-alternative"
                className="group rounded-2xl border border-border bg-card p-5 transition-colors hover:border-rose-400/50"
              >
                <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                  Comparison
                </p>
                <p className="mt-1.5 text-base font-semibold text-foreground group-hover:text-rose-400 transition-colors">
                  PermaRelay vs Upstream →
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Side-by-side overview of PermaRelay and Upstream for 24/7 YouTube streaming.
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
              className="hover:text-foreground transition-colors"
            >
              vs Upstream
            </Link>
            <Link
              href="/vs/gyre-alternative"
              className="font-medium text-foreground transition-colors"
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
