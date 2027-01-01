import type { Metadata } from "next"
import Link from "next/link"
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ListVideo,
  Palette,
  Radio,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Youtube,
} from "lucide-react"
import { BetaCtaLink } from "@/components/beta-cta-link"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { SITE_NAME, absoluteUrl, buildPageMetadata } from "@/lib/seo"

const PAGE_PATH = "/guides/stream-24-7-youtube-without-pc"
const PAGE_URL = absoluteUrl(PAGE_PATH)

export const metadata: Metadata = buildPageMetadata({
  title: "How to Stream 24/7 on YouTube Without a PC",
  description:
    "Step-by-step guide to running a 24/7 YouTube live stream from the cloud without keeping a PC or OBS running. Covers uploads, YouTube sync, playlists, schedules, overlays, and auto-recovery.",
  path: PAGE_PATH,
})

const STEPS = [
  {
    number: "01",
    title: "Upload your prerecorded videos to the cloud",
    icon: UploadCloud,
    summary:
      "Start with clean, ready-to-broadcast MP4 videos — music mixes, ambient loops, study sessions, podcasts, or evergreen reruns.",
    details: [
      "Upload directly from your browser to your private cloud video library.",
      "Keep all loop assets organized in one place instead of relying on a local hard drive.",
      "Reuse the same video across multiple broadcasts or playlists without re-uploading.",
    ],
  },
  {
    number: "02",
    title: "Sync your YouTube channel securely",
    icon: Youtube,
    summary:
      "Connect the destination YouTube channel where your 24/7 broadcast will appear — no manual encoder setup needed.",
    details: [
      "Use YouTube channel sync or paste your YouTube RTMP stream key.",
      "Stream keys are kept protected and hidden inside your studio dashboard.",
      "Manage channel details, titles, and privacy settings right from your browser.",
    ],
  },
  {
    number: "03",
    title: "Build a 24/7 cloud playlist",
    icon: ListVideo,
    summary:
      "Turn single videos or a curated collection into a continuous, seamless live channel that plays around the clock.",
    details: [
      "Loop a single flagship video indefinitely or queue multiple videos in order.",
      "Reorder tracks, refresh your lineup, and keep repeat viewers engaged with variety.",
      "Switch between broadcast items without dropping your live stream or opening desktop software.",
    ],
  },
  {
    number: "04",
    title: "Automate start and stop schedules",
    icon: CalendarClock,
    summary:
      "Run broadcasts on your audience's schedule automatically — ideal for daily shows, morning music streams, or weekend marathons.",
    details: [
      "Pick exact start and end times so you never have to wake up just to click Go Live.",
      "Set recurring broadcast windows that fit your content calendar.",
      "Pair scheduled streams with shareable countdown pages so viewers can set email reminders.",
    ],
  },
  {
    number: "05",
    title: "Apply Brand Kits and live overlays",
    icon: Palette,
    summary:
      "Give your 24/7 broadcast a consistent, polished look without fighting complex desktop scene builders.",
    details: [
      "Apply your channel logo, accent colors, and visual branding across broadcasts.",
      "Add clean on-screen overlays so new viewers instantly recognize your channel.",
      "Save reusable Brand Kits to keep every scheduled show looking cohesive.",
    ],
  },
  {
    number: "06",
    title: "Turn on stream health monitoring and auto-recovery",
    icon: Activity,
    summary:
      "A true 24/7 channel needs peace of mind while you sleep, travel, or work on your next video.",
    details: [
      "PermaRelay continuously checks whether your broadcast is live and healthy.",
      "If a temporary connection hiccup occurs, auto-recovery works to reconnect your stream automatically.",
      "Receive clear status updates so you can focus on growing your audience instead of babysitting a laptop.",
    ],
  },
] as const

const BENEFITS = [
  {
    title: "Zero hardware wear or electricity bills",
    description:
      "Close your laptop and unplug at night. Cloud streaming eliminates noisy fans, overheating GPUs, and 24/7 home power costs.",
  },
  {
    title: "Immune to home Wi-Fi drops",
    description:
      "Your broadcast runs from reliable cloud servers rather than your residential internet, avoiding sudden disconnects when your ISP resets.",
  },
  {
    title: "Built for browser-first workflows",
    description:
      "Launch, monitor, schedule, and brand your stream from any laptop, tablet, or phone — no downloads or plugins required.",
  },
] as const

const FAQS = [
  {
    question: "Can I really stream 24/7 on YouTube without a PC or OBS?",
    answer:
      "Yes. With a cloud live streaming studio like PermaRelay, your prerecorded videos are broadcast directly from cloud servers to YouTube Live. Once your stream is started or scheduled, you can close your browser and turn off your computer completely.",
  },
  {
    question: "Do I need a special YouTube account to go live 24/7?",
    answer:
      "You need a YouTube channel with Live Streaming enabled (YouTube requires channel verification and a one-time activation wait of up to 24 hours for first-time live streamers). After that, you can connect your channel to PermaRelay and broadcast continuously.",
  },
  {
    question: "What kind of content works best for 24/7 cloud streaming?",
    answer:
      "Popular formats include lo-fi and ambient music channels, study-with-me timers, nature and fireplace loops, podcast reruns, educational playlists, meditation streams, and gaming compilation marathons — as long as you own or have rights to the video and audio.",
  },
  {
    question: "How much does it cost to start streaming 24/7 on PermaRelay?",
    answer:
      "You can start with 10 free trial hours to test your workflow end-to-end. When you are ready for ongoing 24/7 broadcasting, PermaRelay's transparent Creator plan is ₹1,499/mo ($19/mo).",
  },
  {
    question: "What happens if my YouTube connection temporarily disconnects?",
    answer:
      "PermaRelay monitors stream health in the background and uses automatic recovery to reconnect your broadcast after transient network interruptions, keeping your channel live with minimal manual intervention.",
  },
] as const

const howToJsonLd = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "How to Stream 24/7 on YouTube Without a PC",
  description:
    "Learn how to launch and maintain a continuous 24/7 YouTube live stream from the cloud using prerecorded videos, playlists, automated schedules, Brand Kits, and stream health auto-recovery.",
  totalTime: "PT15M",
  supply: [
    {
      "@type": "HowToSupply",
      name: "Prerecorded MP4 video files you own or have rights to broadcast",
    },
    {
      "@type": "HowToSupply",
      name: "YouTube channel with Live Streaming enabled",
    },
  ],
  tool: [
    {
      "@type": "HowToTool",
      name: `${SITE_NAME} Cloud Live Streaming Studio`,
    },
  ],
  step: STEPS.map((step, index) => ({
    "@type": "HowToStep",
    position: index + 1,
    name: step.title,
    text: `${step.summary} ${step.details.join(" ")}`,
    url: `${PAGE_URL}#step-${step.number}`,
  })),
}

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: faq.answer,
    },
  })),
}

export default function Stream247GuidePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(howToJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      <Navigation />

      <main>
        {/* Hero Band */}
        <section className="relative overflow-hidden border-b border-border studio-glow">
          <div className="pointer-events-none absolute inset-0 studio-grid opacity-60" />
          <div className="relative mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20">
            <Link
              href="/"
              className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>

            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card/80 px-3 py-1 font-mono text-[11px] font-medium text-rose-400 backdrop-blur-sm">
              <BookOpen className="h-3.5 w-3.5 text-rose-400" />
              <span>Creator Playbook • 24/7 Cloud Streaming</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.1] text-balance">
              How to Stream 24/7 on YouTube Without a PC
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Keeping a laptop or desktop running all day just to loop a YouTube live stream drains
              power, wears out hardware, and breaks the moment your Wi-Fi flickers. Here is the
              complete step-by-step guide to running an always-on YouTube channel directly from the
              cloud.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <BetaCtaLink
                href="/signup"
                rel="nofollow"
                event="creator_start_click"
                location="guide_247_hero"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Radio className="h-4 w-4" />
                Start Free — 10 Trial Hours
                <ArrowRight className="h-4 w-4" />
              </BetaCtaLink>
              <Link
                href="/pricing"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-card px-5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
              >
                View Simple Pricing
              </Link>
            </div>

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-card/70 px-4 py-3 backdrop-blur-sm">
                <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                  Setup Time
                </p>
                <p className="mt-1 text-sm font-semibold text-foreground">About 15 minutes</p>
              </div>
              <div className="rounded-xl border border-border bg-card/70 px-4 py-3 backdrop-blur-sm">
                <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                  Hardware Needed
                </p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  Any web browser (no PC on)
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card/70 px-4 py-3 backdrop-blur-sm">
                <p className="font-mono text-[11px] uppercase tracking-wider text-rose-400">
                  Trial Access
                </p>
                <p className="mt-1 text-sm font-semibold text-foreground">10 free streaming hours</p>
              </div>
            </div>
          </div>
        </section>

        {/* Why Cloud Streaming Beats a Local PC */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="mb-8">
            <p className="font-mono text-xs uppercase tracking-wider text-rose-400">
              Why Go Cloud-First
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Why creators are ditching 24/7 desktop rigs
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {BENEFITS.map((benefit) => (
              <div
                key={benefit.title}
                className="rounded-2xl border border-border bg-card p-6"
              >
                <CheckCircle2 className="h-5 w-5 text-rose-400" />
                <h3 className="mt-3 text-base font-semibold text-foreground">{benefit.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {benefit.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 6-Step Guide */}
        <section className="border-y border-border bg-card/30">
          <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="mb-10">
              <p className="font-mono text-xs uppercase tracking-wider text-rose-400">
                Step-by-Step Walkthrough
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Launch your 24/7 YouTube stream in 6 steps
              </h2>
            </div>

            <div className="space-y-6">
              {STEPS.map((step) => {
                const Icon = step.icon
                return (
                  <article
                    key={step.number}
                    id={`step-${step.number}`}
                    className="rounded-2xl border border-border bg-card p-6 sm:p-8"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/15 font-mono text-xs font-semibold text-rose-400">
                        {step.number}
                      </span>
                      <Icon className="h-4 w-4 text-rose-400" />
                      <h3 className="text-lg font-semibold text-foreground sm:text-xl">
                        {step.title}
                      </h3>
                    </div>

                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
                      {step.summary}
                    </p>

                    <ul className="mt-4 space-y-2">
                      {step.details.map((detail) => (
                        <li
                          key={detail}
                          className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
                        >
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                          <span>{detail}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        {/* Pre-launch Checklist */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-rose-400" />
              <h2 className="text-xl font-semibold text-foreground">
                Quick pre-launch checklist for YouTube compliance
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Before going live continuously, run through these essentials so your channel stays in
              good standing and delivers a smooth viewer experience:
            </p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                "Live Streaming is enabled on your YouTube channel.",
                "You own or hold licenses for every video clip and audio track.",
                "Your video uses clean, seamless start and end frames for smooth loops.",
                "Your stream title, description, and thumbnail clearly match the content.",
                "You have set a shareable countdown page if promoting a scheduled launch.",
                "You tested your playlist with a short run before going fully 24/7.",
              ].map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground"
                >
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* FAQ Section */}
        <section className="border-t border-border bg-card/30">
          <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="mb-8">
              <p className="font-mono text-xs uppercase tracking-wider text-rose-400">FAQ</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                Common questions about 24/7 cloud YouTube streaming
              </h2>
            </div>

            <div className="space-y-4">
              {FAQS.map((faq) => (
                <article
                  key={faq.question}
                  className="rounded-2xl border border-border bg-card p-6"
                >
                  <h3 className="text-base font-semibold text-foreground">{faq.question}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{faq.answer}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom CTA & Cross-Links */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="rounded-2xl border border-border bg-card p-8 text-center sm:p-10">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Ready to take your YouTube channel live 24/7?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              Start in your browser with 10 free trial hours. Transparent Creator pricing is
              ₹1,499/mo ($19/mo) when you are ready to run around the clock.
            </p>
            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <BetaCtaLink
                href="/signup"
                rel="nofollow"
                event="creator_start_click"
                location="guide_247_bottom_cta"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                Start Your Free Trial
                <ArrowRight className="h-4 w-4" />
              </BetaCtaLink>
              <Link
                href="/pricing"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background px-5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
              >
                Compare Plans
              </Link>
            </div>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2">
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
                Compare workflows, trial access, Brand Kits, and pricing transparency side by side.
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
                See how PermaRelay keeps 24/7 loop and playlist streaming simple and predictable.
              </p>
            </Link>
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
              className="font-medium text-foreground transition-colors"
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
