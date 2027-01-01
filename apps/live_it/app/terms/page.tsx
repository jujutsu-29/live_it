import type { Metadata } from "next"
import Link from "next/link"
import {
  AlertTriangle,
  ArrowLeft,
  Cloud,
  FileText,
  Mail,
  Radio,
  Scale,
  ShieldAlert,
  UserCheck,
} from "lucide-react"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { buildPageMetadata } from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of Service",
  description:
    "Terms governing your use of PermaRelay's 24/7 cloud live streaming studio for YouTube, including YouTube channel authorization, content rights, and acceptable use.",
  path: "/terms",
})

const LAST_UPDATED = "April 2026"
const SUPPORT_EMAIL = "rajtilakpandey01@gmail.com"

export default function TermsOfServicePage() {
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
              <FileText className="h-3.5 w-3.5 text-primary" />
              <span>Service Agreement</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Terms of Service
            </h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base leading-relaxed">
              These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of PermaRelay
              (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;). By creating an account or
              using PermaRelay, you agree to these Terms and our{" "}
              <Link
                href="/privacy"
                className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
              >
                Privacy Policy
              </Link>
              .
            </p>
            <p className="mt-4 font-mono text-xs text-muted-foreground">
              Last updated: {LAST_UPDATED}
            </p>
          </div>
        </section>

        {/* Terms Body */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="space-y-8">
            {/* 1. Service Description */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Radio className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  1. Service Description
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                PermaRelay is a cloud-based creator studio that enables creators to upload pre-recorded
                video files and broadcast them continuously (24/7) to YouTube Live from cloud
                servers without keeping a personal computer or local streaming software running.
              </p>
            </article>

            {/* 2. Account & YouTube Channel Authorization */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  2. Account &amp; YouTube Channel Authorization
                </h2>
              </div>
              <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  To use PermaRelay, you must sign in with a valid Google account and provide accurate
                  information. You are responsible for safeguarding your account and for all
                  broadcasts initiated under your account.
                </li>
                <li>
                  To stream to YouTube, you may either connect your YouTube channel via Google OAuth
                  (authorizing the{" "}
                  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground break-all">
                    https://www.googleapis.com/auth/youtube
                  </code>{" "}
                  scope) or enter a valid YouTube RTMP stream key.
                </li>
                <li>
                  You represent that you are the owner or an authorized manager of any YouTube
                  channel you connect to PermaRelay. You may disconnect your channel anytime in{" "}
                  <Link
                    href="/profile"
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    /profile
                  </Link>{" "}
                  or revoke access via{" "}
                  <a
                    href="https://myaccount.google.com/permissions"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    Google Account Permissions
                  </a>
                  .
                </li>
              </ul>
            </article>

            {/* 3. User Content, Copyright & YouTube Compliance */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Scale className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  3. User Content, Copyright &amp; YouTube Compliance
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                You retain full ownership of the videos, thumbnails, and metadata you upload to
                PermaRelay. By uploading content, you grant PermaRelay a limited, non-exclusive, revocable
                license solely to store, process, and transmit that content to YouTube on your
                behalf as directed by you.
              </p>
              <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  <strong className="text-foreground">Rights &amp; Licensing:</strong> You are
                  solely responsible for ensuring that you own or hold all necessary copyrights,
                  music licenses, and permissions for all video, audio, and visual elements you
                  upload and broadcast.
                </li>
                <li>
                  <strong className="text-foreground">YouTube Terms &amp; Guidelines:</strong> By
                  using PermaRelay to stream to YouTube, you agree to comply with the{" "}
                  <a
                    href="https://www.youtube.com/t/terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    YouTube Terms of Service
                  </a>{" "}
                  and the{" "}
                  <a
                    href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    YouTube Community Guidelines
                  </a>
                  .
                </li>
                <li>
                  PermaRelay does not review or endorse user content and is not responsible for
                  copyright claims, Content ID disputes, strikes, or channel actions taken by
                  YouTube.
                </li>
              </ul>
            </article>

            {/* 4. Acceptable Use */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">4. Acceptable Use</h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                You agree not to misuse PermaRelay. Specifically, you must not:
              </p>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  Upload or broadcast unlawful, infringing, fraudulent, deceptive, hateful,
                  harassing, or harmful content.
                </li>
                <li>
                  Attempt to bypass usage limits, storage quotas, authentication checks, or security
                  controls.
                </li>
                <li>
                  Interfere with, overload, or disrupt PermaRelay&apos;s cloud streaming servers,
                  storage infrastructure, or other users&apos; broadcasts.
                </li>
                <li>
                  Use automated scripts or unauthorized tools to abuse YouTube APIs or violate any
                  applicable law or third-party platform policy.
                </li>
              </ul>
            </article>

            {/* 5. Open Beta & Service Availability */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Cloud className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  5. Beta &amp; Service Availability
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                PermaRelay is currently offered in Open Beta on an &ldquo;as is&rdquo; and &ldquo;as
                available&rdquo; basis. While we work to keep cloud broadcasts stable and online
                24/7, we do not guarantee uninterrupted, error-free, or lossless streaming. Service
                availability may be affected by scheduled maintenance, cloud provider outages,
                network conditions, or changes to YouTube&apos;s Live API or RTMP ingest endpoints.
              </p>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                To the fullest extent permitted by applicable law, PermaRelay and its operators disclaim
                all warranties (express or implied) and shall not be liable for any indirect,
                incidental, special, consequential, or punitive damages, including lost revenue,
                lost viewers, or channel interruptions arising from your use of the service.
              </p>
            </article>

            {/* 6. Termination */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">6. Termination</h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                You may stop using PermaRelay at any time by stopping your active streams, deleting your
                uploaded videos, disconnecting your YouTube channel, or requesting full account
                deletion as described in our{" "}
                <Link
                  href="/privacy"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Privacy Policy
                </Link>
                .
              </p>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                We reserve the right to suspend or terminate your access to PermaRelay — and stop any
                active cloud broadcasts — if you violate these Terms, infringe third-party rights,
                or engage in conduct that puts our infrastructure or compliance with Google/YouTube
                policies at risk.
              </p>
            </article>

            {/* 7. Billing, Cancellation & Refunds */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Scale className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  7. Billing, Cancellation &amp; Refunds
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Paid PermaRelay plans are billed on a recurring monthly basis through our
                authorized payment processor. You may cancel your subscription at any time before
                your next renewal date; access continues until the end of the current billing
                period. Full eligibility and refund timelines (5–7 business days for approved
                refunds) are detailed in our{" "}
                <Link
                  href="/refund-policy"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Refund &amp; Cancellation Policy
                </Link>
                .
              </p>
            </article>

            {/* 8. Changes & Contact */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  8. Changes to Terms &amp; Contact
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                We may update these Terms from time to time as PermaRelay evolves. Continued use of the
                service after updated Terms are posted constitutes your acceptance of the revised
                Terms.
              </p>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                If you have questions about these Terms of Service or need support, visit our{" "}
                <Link
                  href="/contact"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Contact page
                </Link>{" "}
                or email us at{" "}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  {SUPPORT_EMAIL}
                </a>
                .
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
            <Link href="/#features" className="hover:text-foreground transition-colors">
              Features
            </Link>
            <Link href="/pricing" className="hover:text-foreground transition-colors">
              Pricing
            </Link>
            <Link href="/privacy" className="hover:text-foreground transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms" className="text-foreground font-medium transition-colors">
              Terms of Service
            </Link>
            <Link href="/refund-policy" className="hover:text-foreground transition-colors">
              Refund Policy
            </Link>
            <Link href="/contact" className="hover:text-foreground transition-colors">
              Contact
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
