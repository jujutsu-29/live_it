import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowRight,
  Cloud,
  Cpu,
  Film,
  KeyRound,
  Library,
  Lock,
  Play,
  Radio,
  Repeat,
  ShieldCheck,
  Square,
  Upload,
  Zap,
} from "lucide-react"
import { Navigation } from "@/components/navigation"
import { BrandLogo } from "@/components/brand-logo"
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
    title: "Upload your video",
    description:
      "Drop an MP4, WEBM, or MOV file straight into your cloud video library with automatic thumbnail previews.",
    icon: Upload,
  },
  {
    number: "02",
    title: "Connect YouTube",
    description:
      "Paste your YouTube stream key once. It stays safely protected in your studio and ready for instant broadcasts.",
    icon: KeyRound,
  },
  {
    number: "03",
    title: "Go live 24/7",
    description:
      "Start a cloud broadcast with one click to loop your video continuously on YouTube — close your laptop and stay live.",
    icon: Radio,
  },
]

const features = [
  {
    icon: Cloud,
    title: "Always-On Cloud Streaming",
    description: "Your videos stream continuously from the cloud so you can keep streaming with your computer off.",
  },
  {
    icon: Lock,
    title: "Secure Stream Key Protection",
    description: "Your YouTube stream keys are safely encrypted and kept hidden throughout your studio.",
  },
  {
    icon: Zap,
    title: "One-Click Go Live & Stop",
    description: "Start or stop a broadcast directly from your video library and track your live status in real time.",
  },
  {
    icon: Library,
    title: "Cloud Video Library",
    description: "Organize pre-recorded videos, see what is ready to stream, and upload files up to 5 GB each.",
  },
  {
    icon: Cpu,
    title: "No Computer Required",
    description: "No streaming software left open overnight, no home Wi-Fi drops, and no overheating laptops.",
  },
  {
    icon: Repeat,
    title: "Built for 24/7 Channels",
    description: "Ideal for lo-fi music, ambient rain, study streams, podcasts, and continuous community radio.",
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
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-live-pulse" />
              <span>24/7 YouTube Live Streaming from the Cloud</span>
            </div>

            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl md:text-6xl leading-[1.08]">
              Stream pre-recorded videos live.
              <span className="block text-primary mt-1">24/7 from the cloud.</span>
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg text-pretty leading-relaxed">
              Upload your video once, add your YouTube stream key, and let PermaRelay run a continuous
              24/7 broadcast — even when your computer is turned off.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="w-full sm:w-auto px-6">
                <Link href="/signup">
                  Open Studio Free
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="w-full sm:w-auto bg-card/60 px-6 backdrop-blur-sm"
              >
                <Link href="/pricing">View Pricing</Link>
              </Button>
            </div>
          </div>

          {/* Broadcast Control Room Mockup */}
          <div className="mx-auto mt-14 max-w-5xl animate-scale-in">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_24px_80px_-24px_rgba(0,0,0,0.65)]">
              {/* Mockup Window Chrome */}
              <div className="flex h-10 items-center justify-between gap-2 border-b border-border bg-sidebar px-3 sm:px-4">
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-700" />
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-700" />
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-zinc-700" />
                  <span className="ml-2 truncate font-mono text-[11px] text-muted-foreground sm:ml-3">
                    permarelay.co.in / video-library
                  </span>
                </div>
                <div className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/40 bg-primary/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary animate-live-pulse" />
                  ON AIR
                </div>
              </div>

              {/* Mockup Body */}
              <div className="grid md:grid-cols-[190px_1fr]">
                {/* Mock Sidebar */}
                <div className="hidden md:flex flex-col border-r border-border bg-sidebar/70 p-3 space-y-1">
                  <div className="mb-3 px-2 py-1">
                    <BrandLogo />
                  </div>
                  {[
                    { label: "Video Library", active: true, visible: true },
                    { label: "Dashboard", active: false, visible: true },
                    { label: "Schedule", active: false, visible: featureFlags.schedule },
                    { label: "Destinations", active: false, visible: true },
                    { label: "Settings", active: false, visible: true },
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

                {/* Mock Main Control Area */}
                <div className="p-4 sm:p-6 space-y-5 bg-background/60">
                  {/* Live Monitor Frame */}
                  <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                    <div className="relative aspect-video overflow-hidden rounded-xl border border-primary/30 bg-zinc-950 p-4 flex flex-col justify-between">
                      <div className="absolute inset-0 studio-grid opacity-50" />
                      <div className="relative flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/20 border border-primary/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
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
                        <span>1080p · Cloud Stream</span>
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <ShieldCheck className="h-3 w-3" /> Key Protected
                        </span>
                      </div>
                    </div>

                    {/* Mock Asset Queue */}
                    <div className="flex flex-col gap-3">
                      <div className="rounded-xl border border-primary/30 bg-card p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground truncate">
                            Lo-Fi Rain Loop (4h)
                          </span>
                          <span className="font-mono text-[10px] text-primary">LIVE</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div className="h-full w-3/4 rounded-full bg-primary" />
                        </div>
                        <div className="flex items-center justify-between pt-0.5">
                          <span className="font-mono text-[10px] text-muted-foreground">
                            YouTube Live
                          </span>
                          <span className="inline-flex items-center gap-1 rounded bg-destructive/15 px-2 py-0.5 text-[10px] font-medium text-destructive">
                            <Square className="h-2.5 w-2.5" /> Stop Live
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                            <Film className="h-3.5 w-3.5 text-muted-foreground" />
                            Fireplace Ambience 4K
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
      <section id="how-it-works" className="border-b border-border py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-xl">
            <p className="font-mono text-xs font-medium uppercase tracking-widest text-primary">
              Workflow
            </p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              From video file to live channel in three steps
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
                      <Icon className="h-4 w-4" />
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

      {/* Features Grid */}
      <section id="features" className="border-b border-border py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-xl">
            <p className="font-mono text-xs font-medium uppercase tracking-widest text-primary">
              Features
            </p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Everything you need for continuous cloud streaming
            </h2>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon
              return (
                <div
                  key={feature.title}
                  className="rounded-xl border border-border bg-card p-6 transition-colors hover:border-primary/30"
                >
                  <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">{feature.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                    {feature.description}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* CTA Band */}
      <section className="relative overflow-hidden py-20 sm:py-24 studio-glow">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl text-balance">
            Launch your first 24/7 YouTube stream today
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground">
            Sign in with Google, upload a pre-recorded video, and run your 24/7 broadcasts from one
            simple creator studio.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="w-full sm:w-auto px-8">
              <Link href="/signup">
                Get Started Free
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full sm:w-auto bg-card/60">
              <Link href="/signin">Sign In</Link>
            </Button>
          </div>
        </div>
      </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-sidebar py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <BrandLogo />
          <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
            <Link href="/#features" className="hover:text-foreground transition-colors">
              Features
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
