import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft, Database, KeyRound, Lock, Mail, ShieldCheck, Trash2 } from "lucide-react"
import { BrandLogo } from "@/components/brand-logo"
import { Navigation } from "@/components/navigation"
import { buildPageMetadata } from "@/lib/seo"

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy Policy",
  description:
    "How PermaRelay collects, uses, protects, and deletes your Google account data, YouTube Live credentials, and uploaded videos.",
  path: "/privacy",
})

const LAST_UPDATED = "April 2026"
const SUPPORT_EMAIL = "rajtilakpandey01@gmail.com"

const highlights = [
  {
    icon: Lock,
    title: "Encrypted at Rest",
    description: "OAuth tokens and YouTube RTMP stream keys are encrypted before storage.",
  },
  {
    icon: ShieldCheck,
    title: "Google Limited Use",
    description: "Strict compliance with Google API Services User Data Policy.",
  },
  {
    icon: Trash2,
    title: "Full User Control",
    description: "Disconnect YouTube, revoke Google access, or delete data anytime.",
  },
]

export default function PrivacyPolicyPage() {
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
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              <span>Legal &amp; Data Protection</span>
            </div>

            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Privacy Policy
            </h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base leading-relaxed">
              This Privacy Policy explains how PermaRelay (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or
              &ldquo;us&rdquo;) collects, uses, stores, and protects your information when you use
              our 24/7 cloud live streaming studio for YouTube.
            </p>
            <p className="mt-4 font-mono text-xs text-muted-foreground">
              Last updated: {LAST_UPDATED}
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {highlights.map((item) => {
                const Icon = item.icon
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-border bg-card/80 p-4 backdrop-blur-sm"
                  >
                    <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h2 className="text-xs font-semibold text-foreground">{item.title}</h2>
                    <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Policy Body */}
        <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="space-y-8">
            {/* 1. Data Collected */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Database className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  1. Information We Collect
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                We collect only the minimum information required to authenticate your account,
                connect your YouTube channel, and run your cloud live broadcasts:
              </p>
              <ul className="mt-4 space-y-3 text-sm text-muted-foreground leading-relaxed">
                <li className="rounded-xl border border-border/80 bg-background/50 p-4">
                  <strong className="text-foreground">Google Account Identity:</strong> When you
                  sign in with Google using standard OAuth scopes (
                  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                    openid
                  </code>
                  ,{" "}
                  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                    email
                  </code>
                  ,{" "}
                  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                    profile
                  </code>
                  ), we receive your Google account ID, name, email address, and profile picture URL.
                </li>
                <li className="rounded-xl border border-border/80 bg-background/50 p-4">
                  <strong className="text-foreground">Optional YouTube Live Access:</strong> If you
                  choose to connect your YouTube channel for automated broadcasting, we request the{" "}
                  <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground break-all">
                    https://www.googleapis.com/auth/youtube
                  </code>{" "}
                  scope. This allows PermaRelay to read your YouTube channel metadata (such as channel ID
                  and channel title) and configure your YouTube Live broadcast and RTMP stream
                  ingest settings (including your RTMP ingest URL and stream key). Alternatively,
                  you may manually provide a YouTube RTMP stream key.
                </li>
                <li className="rounded-xl border border-border/80 bg-background/50 p-4">
                  <strong className="text-foreground">Creator-Uploaded Content:</strong> Pre-recorded
                  video files (such as MP4, WEBM, or MOV), thumbnails, video titles, and broadcast
                  configuration preferences that you upload to your PermaRelay cloud video library.
                </li>
                <li className="rounded-xl border border-border/80 bg-background/50 p-4">
                  <strong className="text-foreground">Operational &amp; Broadcast Metadata:</strong>{" "}
                  Stream status (live, stopped, error), timestamps, and technical diagnostics
                  necessary to start, monitor, and stop your cloud streams reliably.
                </li>
              </ul>
            </article>

            {/* 2. How Data Is Used */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  2. How We Use Your Data
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                We use your information strictly to deliver and operate PermaRelay&apos;s user-facing
                cloud streaming features:
              </p>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>Authenticate your PermaRelay Creator Studio account and maintain your session.</li>
                <li>Verify your connected YouTube channel and configure your live broadcast destination.</li>
                <li>Store your uploaded videos and run user-initiated 24/7 cloud live broadcasts to YouTube.</li>
                <li>Display real-time broadcast status, troubleshoot stream errors, and prevent abuse.</li>
              </ul>
              <div className="mt-5 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm text-foreground">
                <strong>No Sale or Advertising Use:</strong> We never sell, rent, or trade your
                personal information, Google user data, YouTube data, or uploaded videos. We never
                use your data for advertising, ad targeting, or marketing brokerage, and we do not
                use Google user data to train generalized artificial intelligence or machine learning
                models.
              </div>
            </article>

            {/* 3. Google API Services User Data Policy & Limited Use */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  3. Google API Services User Data Policy &amp; Limited Use
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                PermaRelay&apos;s use and transfer to any other app of information received from Google
                APIs will adhere to the{" "}
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Google API Services User Data Policy
                </a>
                , including the Limited Use requirements.
              </p>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                PermaRelay also uses YouTube API Services in compliance with the{" "}
                <a
                  href="https://developers.google.com/youtube/terms/api-services-terms-of-service"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  YouTube API Services Terms of Service
                </a>
                . Your use of YouTube features through PermaRelay is also subject to the{" "}
                <a
                  href="https://policies.google.com/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Google Privacy Policy
                </a>
                .
              </p>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  We only request the Google and YouTube permissions necessary for the features you
                  explicitly choose to use.
                </li>
                <li>
                  We do not transfer Google user data to third parties except to cloud infrastructure
                  providers required to host and operate the service, to comply with applicable law,
                  or with your affirmative consent.
                </li>
                <li>
                  Human access to Google user data is prohibited except with your explicit consent
                  for support requests, when necessary for security or abuse investigations, or as
                  required by law.
                </li>
              </ul>
            </article>

            {/* 4. Storage & Security */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  4. Data Storage &amp; Security
                </h2>
              </div>
              <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  <strong className="text-foreground">Encrypted Credentials:</strong> Google/YouTube
                  OAuth tokens and YouTube RTMP stream keys are encrypted at rest before being stored
                  in our database and are hidden across the PermaRelay user interface.
                </li>
                <li>
                  <strong className="text-foreground">Private Cloud Media Storage:</strong> Videos
                  and thumbnails you upload are stored privately in cloud object storage and accessed
                  only through authenticated, time-limited signed URLs for your studio playback and
                  active cloud broadcasts.
                </li>
                <li>
                  <strong className="text-foreground">Transport Security:</strong> All connections
                  between your browser, PermaRelay servers, cloud storage, and Google/YouTube APIs are
                  protected using HTTPS/TLS encryption in transit.
                </li>
              </ul>
            </article>

            {/* 5. Data Retention, Revocation & Deletion */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Trash2 className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  5. Data Retention, Revocation &amp; Deletion
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                We retain your account data, connected YouTube credentials, and uploaded videos only
                for as long as your account remains active or as needed to provide the service. You
                have full control to revoke access or delete your data at any time:
              </p>
              <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm text-muted-foreground leading-relaxed">
                <li>
                  <strong className="text-foreground">Disconnect YouTube in PermaRelay:</strong> Visit
                  your{" "}
                  <Link
                    href="/profile"
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    Destinations &amp; Profile (/profile)
                  </Link>{" "}
                  page to disconnect your YouTube channel and remove stored YouTube OAuth tokens and
                  stream keys.
                </li>
                <li>
                  <strong className="text-foreground">Revoke Google Account Access:</strong> You can
                  revoke PermaRelay&apos;s access to your Google account and YouTube channel at any time
                  directly from{" "}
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
                <li>
                  <strong className="text-foreground">Delete Uploaded Videos:</strong> You can
                  delete individual videos and thumbnails anytime from your Video Library, which
                  removes them from cloud storage.
                </li>
                <li>
                  <strong className="text-foreground">Full Account Deletion:</strong> To request
                  permanent deletion of your PermaRelay account and all associated records, tokens, and
                  media files, email us at{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}?subject=PermaRelay%20Account%20Deletion%20Request`}
                    className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                  >
                    {SUPPORT_EMAIL}
                  </a>{" "}
                  from your registered email address. We fulfill verified deletion requests promptly
                  and within 30 days.
                </li>
              </ul>
            </article>

            {/* 6. Changes & Contact */}
            <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <div className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold text-foreground">
                  6. Policy Updates &amp; Contact Us
                </h2>
              </div>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                We may update this Privacy Policy periodically to reflect improvements to PermaRelay or
                changes in legal requirements. When we make changes, we will update the &ldquo;Last
                updated&rdquo; date at the top of this page.
              </p>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                If you have questions about this Privacy Policy, our data practices, or your privacy
                rights, please contact us at{" "}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  {SUPPORT_EMAIL}
                </a>
                . You can also review our{" "}
                <Link
                  href="/terms"
                  className="font-medium text-primary underline underline-offset-4 hover:opacity-80"
                >
                  Terms of Service
                </Link>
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
            <Link href="/privacy" className="text-foreground font-medium transition-colors">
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
