import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowLeft,
  Clock,
  Globe,
  HelpCircle,
  Mail,
  ShieldCheck,
} from "lucide-react"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { Button } from "@/components/ui/button"
import { buildPageMetadata } from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: "Contact Us",
  description:
    "Contact PermaRelay support for creator onboarding, billing, subscription refunds, YouTube channel setup, and technical assistance.",
  path: "/contact",
})

const SUPPORT_EMAIL = "rajtilakpandey01@gmail.com"

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navigation />

      <main>
        {/* Header Band */}
        <section className="relative overflow-hidden border-b border-border studio-glow">
          <div className="pointer-events-none absolute inset-0 studio-grid opacity-60" />
          <div className="relative mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16">
            <Link
              href="/"
              className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>

            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card/80 px-3 py-1 font-mono text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
              <Mail className="h-3.5 w-3.5 text-primary" />
              <span>Creator Support</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Contact PermaRelay
            </h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base leading-relaxed">
              Need help setting up your 24/7 YouTube stream, managing a subscription, or
              requesting a refund? Reach out directly and we&apos;ll get back to you promptly.
            </p>
          </div>
        </section>

        {/* Contact Details */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="grid gap-6 sm:grid-cols-2">
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 text-primary" />
                  <h2 className="text-lg font-semibold text-foreground">
                    Email Support &amp; Billing
                  </h2>
                </div>
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                  For technical assistance, YouTube channel sync questions, billing inquiries,
                  cancellations, or data deletion requests:
                </p>
                <p className="mt-4 font-mono text-sm font-medium text-foreground break-all">
                  {SUPPORT_EMAIL}
                </p>
              </div>
              <div className="mt-6">
                <Button asChild className="w-full sm:w-auto">
                  <a href={`mailto:${SUPPORT_EMAIL}?subject=PermaRelay%20Support`}>
                    <Mail className="mr-2 h-4 w-4" />
                    Send Email
                  </a>
                </Button>
              </div>
            </article>

            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8 space-y-5">
              <div className="flex items-start gap-3">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Response Hours</h2>
                  <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                    Monday – Saturday, 10:00 AM – 7:00 PM IST. We reply to all support and billing
                    emails within 24–48 business hours.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Globe className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Service &amp; Operator</h2>
                  <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                    PermaRelay Cloud Streaming Studio (<span className="font-mono text-xs text-foreground">permarelay.co.in</span>), operated from India.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Policies &amp; Legal</h2>
                  <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                    Review our{" "}
                    <Link
                      href="/refund-policy"
                      className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                    >
                      Refund &amp; Cancellation Policy
                    </Link>
                    ,{" "}
                    <Link
                      href="/terms"
                      className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                    >
                      Terms of Service
                    </Link>
                    , and{" "}
                    <Link
                      href="/privacy"
                      className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                    >
                      Privacy Policy
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </article>
          </div>

          <article className="mt-6 rounded-2xl border border-border bg-card p-6 sm:p-8">
            <div className="flex items-center gap-2.5">
              <HelpCircle className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold text-foreground">
                Include these details for faster help
              </h2>
            </div>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              <li>Your PermaRelay account email address</li>
              <li>For billing/refunds: your payment or subscription reference ID</li>
              <li>For stream issues: the approximate time of the broadcast and any error message shown</li>
            </ul>
          </article>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-sidebar py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <BrandLogo />
          <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground">
            <Link href="/pricing" className="hover:text-foreground transition-colors">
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
            <Link href="/contact" className="text-foreground font-medium transition-colors">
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
