import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowLeft,
  Clock,
  CreditCard,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { buildPageMetadata } from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: "Refund & Cancellation Policy",
  description:
    "PermaRelay subscription cancellation, refund eligibility, billing dispute, and payout timeline policy.",
  path: "/refund-policy",
})

const LAST_UPDATED = "January 2027"
const SUPPORT_EMAIL = "rajtilakpandey01@gmail.com"

export default function RefundPolicyPage() {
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
              <RefreshCw className="h-3.5 w-3.5 text-primary" />
              <span>Billing &amp; Refunds</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Refund &amp; Cancellation Policy
            </h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base leading-relaxed">
              This policy explains how subscription cancellations, refunds, and billing inquiries
              are handled for PermaRelay paid plans and digital cloud streaming services.
            </p>
            <p className="mt-4 font-mono text-xs text-muted-foreground">
              Last updated: {LAST_UPDATED}
            </p>
          </div>
        </section>

        {/* Policy Sections */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="space-y-8">
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <CreditCard className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  1. Subscription Cancellations
                </h2>
              </div>
              <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  You may cancel your monthly PermaRelay subscription at any time from your
                  account billing settings or by emailing{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    {SUPPORT_EMAIL}
                  </a>{" "}
                  prior to your next renewal date.
                </li>
                <li>
                  Once canceled, auto-renewal stops immediately and you will not be billed for the
                  following billing cycle.
                </li>
                <li>
                  Your paid plan access remains active until the end of your current paid billing
                  period, after which your account safely reverts to the Free tier without deleting
                  your uploaded library videos.
                </li>
              </ul>
            </article>

            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  2. Refund Eligibility
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Because PermaRelay provisions dedicated cloud streaming and media bandwidth on
                demand, subscription fees are generally non-refundable once streaming hours have
                been consumed. However, we gladly issue full refunds in the following situations:
              </p>
              <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  <strong className="text-foreground">7-Day Initial Guarantee:</strong> First-time
                  paid subscribers who request a refund within 7 calendar days of their initial
                  charge and have not significantly consumed paid streaming hours.
                </li>
                <li>
                  <strong className="text-foreground">Duplicate or Erroneous Charges:</strong> Any
                  accidental duplicate payment or billing error is refunded in full.
                </li>
                <li>
                  <strong className="text-foreground">Unresolved Technical Failure:</strong> If a
                  verified platform outage prevents you from broadcasting and our support team
                  cannot resolve the issue within 48 hours.
                </li>
              </ul>
            </article>

            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Clock className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  3. Refund Processing Timeline
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Approved refunds are initiated within <strong className="text-foreground">2 business days</strong>{" "}
                and credited back to your original payment method (UPI, debit/credit card, or bank
                account) within <strong className="text-foreground">5–7 business days</strong>,
                depending on your bank or payment provider.
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  4. How to Request a Refund or Cancellation
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Email us at{" "}
                <a
                  href={`mailto:${SUPPORT_EMAIL}?subject=PermaRelay%20Refund%20or%20Cancellation%20Request`}
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  {SUPPORT_EMAIL}
                </a>{" "}
                with your registered account email, payment/order ID, and a brief reason. You can
                also reach our team via our{" "}
                <Link
                  href="/contact"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Contact page
                </Link>
                . We respond to all billing requests within 24–48 business hours.
              </p>
            </article>
          </div>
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
            <Link href="/refund-policy" className="text-foreground font-medium transition-colors">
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
