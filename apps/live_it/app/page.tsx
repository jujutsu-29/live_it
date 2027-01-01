import type { Metadata } from "next"
import Link from "next/link"
import {
  Activity,
  ArrowRight,
  BellRing,
  CalendarClock,
  Film,
  KeyRound,
  Layers,
  ListVideo,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Upload,
  Video,
} from "lucide-react"
import { Navigation } from "@/components/navigation"
import { BrandLogo } from "@/components/brand-logo"
import { BetaCtaLink } from "@/components/beta-cta-link"
import { Button } from "@/components/ui/button"
import { features as featureFlags } from "@/lib/features"
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
  buildPageMetadata,
} from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  path: "/",
})

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/icon`,
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      name: SITE_NAME,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Web",
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      publisher: {
        "@id": `${SITE_URL}/#organization`,
      },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
    },
  ],
}

const steps = [
  {
    number: "01",
    title: "Record or upload your video",
    description:
      "Record in the Browser Studio or upload an MP4, WEBM, or MOV file into your cloud video library with automatic thumbnail previews.",
    icon: Upload,
  },
  {
    number: "02",
    title: "Connect YouTube & apply your brand",
    description:
      "Connect your YouTube channel or add your encrypted stream key once, then layer your Brand Kit logo and live overlays.",
    icon: KeyRound,
  },
  {
    number: "03",
    title: "Schedule & launch 24/7 cloud streams",
    description:
      "Schedule broadcasts ahead of time or launch a continuous looping YouTube stream in one click — close your laptop and stay live.",
    icon: Radio,
  },
]

const features = [
  {
    icon: ListVideo,
    badge: "Always-On",
    title: "24/7 Cloud Playlists & Loop Channels",
    description:
      "Queue multiple prerecorded videos into continuous looping broadcasts that keep running even when your computer is turned off.",
  },
  {
    icon: CalendarClock,
    badge: "Automated",
    title: "Automated Stream Scheduling",
    description:
      "Pick a date and time for hands-free broadcast start and stop, so your channel goes live on schedule without manual supervision.",
  },
  {
    icon: Video,
    badge: "Record",
    title: "Browser Studio & Cloud Save",
    description:
      "Capture camera, microphone, and screen shares directly in your browser and save recordings straight to your cloud Video Library.",
  },
  {
    icon: Layers,
    badge: "Branding",
    title: "Brand Kits & Live Overlays",
    description:
      "Upload your channel logo and layer lower-thirds, Now Playing badges, countdown timers, and scrolling tickers onto live broadcasts.",
  },
  {
    icon: ShieldCheck,
    badge: "Security",
    title: "Encrypted Stream Key Protection",
    description:
      "Connect your YouTube channel or store your stream key once — encrypted on the server and never exposed back to the browser.",
  },
  {
    icon: Activity,
    badge: "Monitoring",
    title: "Live Stream Health & Auto-Recovery",
    description:
      "Track real-time bitrate, FPS, and an uptime sparkline, backed by self-healing reconnects that recover from interruptions automatically.",
  },
  {
    icon: BellRing,
    badge: "Audience Growth",
    title: "Shareable Countdown & Reminder Pages",
    description:
      "Publish a clean public watch and countdown link with one-click calendar export and viewer email reminders before you go live.",
  },
  {
    icon: RefreshCw,
    badge: "Stream Ready",
    title: "One-Click YouTube Sync & Media Checks",
    description:
      "Sync your YouTube channel in one click and run automatic stream-readiness validation so every upload broadcasts cleanly.",
  },
]

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <Navigation />

      <main>
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-border studio-glow">
          <div className="pointer-events-none absolute inset-0 studio-grid opacity-70" />
          <div className="relative mx-auto max-w-6xl px-4 pb-20 pt-16 sm:px-6 md:pt-24">
            <div className="mx-auto max-w-3xl text-center animate-slide-up">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/80 px-3 py-1 font-mono text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-primary animate-live-pulse"
                />
                <span>PermaRelay · Always-On Cloud Broadcast Studio</span>
              </div>

              <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl md:text-6xl leading-[1.08]">
                Your 24/7 Cloud Broadcast Studio.
                <span className="block text-rose-400 mt-1">
                  Record, brand, schedule, and stay live — automatically.
                </span>
              </h1>

              <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg text-pretty leading-relaxed">
                Record in your browser or upload from your library, apply custom Brand Kits and live
                overlays, queue 24/7 looping playlists, and broadcast hands-free to YouTube Live —
                with Twitch and multi-platform connectors rolling out next.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button asChild size="lg" className="w-full sm:w-auto px-6">
                  <BetaCtaLink
                    href="/signup"
                    event="creator_start_click"
                    location="hero_primary"
                    rel="nofollow"
                  >
                    Start Beta Free
                    <ArrowRight aria-hidden="true" className="ml-1.5 h-4 w-4" />
                  </BetaCtaLink>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto bg-card/60 px-6 backdrop-blur-sm"
                >
                  <BetaCtaLink
                    href="/pricing"
                    event="beta_cta_click"
                    location="hero_secondary"
                  >
                    View Beta Pricing
                  </BetaCtaLink>
                </Button>
              </div>
            </div>

            {/* Decorative Broadcast Preview */}
            <div aria-hidden="true" className="mx-auto mt-14 max-w-5xl animate-scale-in">
              <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_24px_80px_-24px_rgba(0,0,0,0.65)]">
                {/* Preview Window Chrome */}
                <div className="flex h-10 items-center justify-between gap-2 border-b border-border bg-sidebar px-3 sm:px-4">
                  <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-700" />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-700" />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-700" />
                    <span className="ml-2 truncate font-mono text-[11px] text-muted-foreground sm:ml-3">
                      PermaRelay · Cloud Broadcast Studio
                    </span>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/40 bg-primary/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary animate-live-pulse" />
                    ON AIR
                  </div>
                </div>

                {/* Preview Body */}
                <div className="grid md:grid-cols-[190px_1fr]">
                  {/* Preview Sidebar */}
                  <div className="hidden md:flex flex-col border-r border-border bg-sidebar/70 p-3 space-y-1">
                    <div className="mb-3 px-2 py-1">
                      <BrandLogo />
                    </div>
                    {[
                      { label: "Video Library", active: true, visible: true },
                      { label: "Playlists", active: false, visible: featureFlags.playlists },
                      { label: "Schedule", active: false, visible: featureFlags.schedule },
                      { label: "Studio", active: false, visible: featureFlags.studio },
                      { label: "Overlays", active: false, visible: featureFlags.overlays },
                      { label: "Stream Health", active: false, visible: featureFlags.streamHealth },
                      { label: "YouTube Key", active: false, visible: true },
                    ]
                      .filter((item) => item.visible)
                      .map((item) => (
                        <div
                          key={item.label}
                          className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                            item.active
                              ? "border border-border bg-secondary text-foreground"
                              : "text-muted-foreground"
                          }`}
                        >
                          {item.label}
                        </div>
                      ))}
                  </div>

                  {/* Preview Main Control Area */}
                  <div className="p-4 sm:p-6 space-y-5 bg-background/60">
                    {/* Live Monitor Frame */}
                    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                      <div className="relative aspect-video overflow-hidden rounded-xl border border-primary/30 bg-zinc-950 p-4 flex flex-col justify-between">
                        <div className="absolute inset-0 studio-grid opacity-50" />
                        <div className="relative flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/20 border border-primary/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-live-pulse" />
                            LIVE · LOOP
                          </span>
                          <span className="rounded bg-black/60 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                            YouTube Live
                          </span>
                        </div>
                        <div className="relative flex flex-col items-center justify-center gap-2 text-center my-auto">
                          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-primary/40 bg-primary/15 text-primary">
                            <Radio className="h-5 w-5" />
                          </div>
                          <p className="text-sm font-medium text-white">
                            Late Night Lo-Fi Radio — 24/7 Study Beats
                          </p>
                        </div>
                        <div className="relative flex items-center justify-between text-[11px] font-mono text-zinc-400">
                          <span>Cloud Loop · YouTube</span>
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <ShieldCheck className="h-3 w-3" /> Key Protected
                          </span>
                        </div>
                      </div>

                      {/* Preview Asset Queue */}
                      <div className="flex flex-col gap-3">
                        <div className="rounded-xl border border-primary/30 bg-card p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-foreground truncate">
                              Lo-Fi Rain Loop (4h)
                            </span>
                            <span className="font-mono text-[10px] text-rose-400">LIVE</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                            <div className="h-full w-3/4 rounded-full bg-primary" />
                          </div>
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              YouTube Live
                            </span>
                            <span className="inline-flex items-center gap-1 rounded bg-destructive/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                              <Square className="h-2.5 w-2.5" /> Stop Live
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                              <Film className="h-3.5 w-3.5 text-muted-foreground" />
                              Fireplace Ambience Loop
                            </span>
                            <span className="font-mono text-[10px] text-emerald-400">READY</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              02:00:00
                            </span>
                            <span className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-[10px] font-medium text-foreground">
                              <Play className="h-2.5 w-2.5" /> Go Live
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                              <Film className="h-3.5 w-3.5 text-muted-foreground" />
                              Deep Focus Synth Mix
                            </span>
                            <span className="font-mono text-[10px] text-emerald-400">READY</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              01:30:00
                            </span>
                            <span className="inline-flex items-center gap-1 rounded bg-secondary px-2 py-0.5 text-[10px] font-medium text-foreground">
                              <Play className="h-2.5 w-2.5" /> Go Live
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="border-b border-border py-20 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-xl">
              <p className="font-mono text-xs font-medium uppercase tracking-widest text-rose-400">
                Studio Workflow
              </p>
              <h2
                id="how-it-works-heading"
                className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl"
              >
                From recording or upload to an always-on channel in three steps
              </h2>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {steps.map((step) => {
                const Icon = step.icon
                return (
                  <div
                    key={step.number}
                    className="rounded-2xl border border-border bg-card p-6 transition-colors hover:border-primary/30"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-secondary text-foreground">
                        <Icon aria-hidden="true" className="h-4 w-4" />
                      </div>
                      <span className="font-mono text-xs font-medium text-muted-foreground">
                        {step.number}
                      </span>
                    </div>
                    <h3 className="mt-5 text-base font-semibold text-foreground">{step.title}</h3>
                    <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                      {step.description}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* What PermaRelay Offers */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="border-b border-border py-20 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <p className="font-mono text-xs font-medium uppercase tracking-widest text-rose-400">
                  What PermaRelay Offers
                </p>
                <h2
                  id="features-heading"
                  className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl"
                >
                  Everything live in Production for always-on cloud streaming
                </h2>
                <p className="mt-3 text-sm text-muted-foreground sm:text-base leading-relaxed">
                  Built for creators who want continuous 24/7 channels, browser recording,
                  on-stream branding, hands-free scheduling, and reliable broadcast monitoring
                  without keeping a laptop on.
                </p>
              </div>
              <div className="inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] font-medium text-emerald-300">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                />
                <span>Live in Production</span>
              </div>
            </div>

            <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((feature) => {
                const Icon = feature.icon
                return (
                  <article
                    key={feature.title}
                    className="group flex flex-col rounded-2xl border border-border bg-card p-6 transition-colors hover:border-primary/40 hover:bg-card/90"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary transition-colors group-hover:border-primary/40 group-hover:bg-primary/15">
                        <Icon aria-hidden="true" className="h-4 w-4" />
                      </div>
                      <span className="rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        {feature.badge}
                      </span>
                    </div>
                    <h3 className="mt-5 text-base font-semibold text-foreground">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                      {feature.description}
                    </p>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        {/* CTA Band */}
        <section
          aria-labelledby="beta-cta-heading"
          className="relative overflow-hidden py-20 sm:py-24 studio-glow"
        >
          <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
            <h2
              id="beta-cta-heading"
              className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl text-balance"
            >
              Run your 24/7 channel from your PermaRelay Cloud Broadcast Studio
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground">
              Create your free account, record or upload a video, apply your Brand Kit and overlays,
              and broadcast continuously to YouTube Live without leaving your computer on.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="w-full sm:w-auto px-8">
                <BetaCtaLink
                  href="/signup"
                  event="creator_start_click"
                  location="cta_band_primary"
                  rel="nofollow"
                >
                  Get Started Free
                  <ArrowRight aria-hidden="true" className="ml-1.5 h-4 w-4" />
                </BetaCtaLink>
              </Button>
              <Button asChild variant="outline" size="lg" className="w-full sm:w-auto bg-card/60">
                <BetaCtaLink
                  href="/signin"
                  event="beta_cta_click"
                  location="cta_band_signin"
                  rel="nofollow"
                >
                  Sign In
                </BetaCtaLink>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-sidebar py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <BrandLogo />
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground"
          >
            <Link href="/#features" className="hover:text-foreground transition-colors">
              Features
            </Link>
            <Link href="/#how-it-works" className="hover:text-foreground transition-colors">
              How it works
            </Link>
            <Link href="/pricing" className="hover:text-foreground transition-colors">
              Pricing
            </Link>
            <Link
              href="/guides/stream-24-7-youtube-without-pc"
              className="hover:text-foreground transition-colors"
            >
              Guides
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
            <Link
              href="/signin"
              rel="nofollow"
              className="hover:text-foreground transition-colors"
            >
              Sign In
            </Link>
          </nav>
          <p className="text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} PermaRelay. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  )
}
