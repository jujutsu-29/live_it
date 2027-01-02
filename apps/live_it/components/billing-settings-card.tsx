"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FlaskConical,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react"
import { formatStorageBytes } from "@/lib/growth/plans"
import type {
  BillingProvider,
  BillingSummaryResponse,
  RazorpaySubscriptionCheckoutConfig,
} from "@/lib/billing/types"
import type { PlanId } from "@/lib/growth/plans"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

function formatRenewalDate(iso: string | null): string {
  if (!iso) return "No renewal scheduled"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "No renewal scheduled"
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(date)
}

function statusLabel(status: string, cancelAtPeriodEnd: boolean): {
  label: string
  variant: "default" | "secondary" | "destructive" | "outline"
} {
  if (cancelAtPeriodEnd && status !== "canceled") {
    return { label: "Cancels at renewal", variant: "outline" }
  }
  switch (status) {
    case "active":
      return { label: "Active", variant: "default" }
    case "trialing":
      return { label: "Trial", variant: "secondary" }
    case "past_due":
      return { label: "Payment due", variant: "destructive" }
    case "canceled":
      return { label: "Canceled", variant: "outline" }
    default:
      return { label: "Free plan", variant: "secondary" }
  }
}

type RazorpayCheckoutConstructor = new (options: Record<string, unknown>) => {
  open: () => void
}

function getRazorpayConstructor(): RazorpayCheckoutConstructor | undefined {
  if (typeof window === "undefined") return undefined
  return (window as unknown as { Razorpay?: RazorpayCheckoutConstructor }).Razorpay
}

let razorpayScriptPromise: Promise<boolean> | null = null

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false)
  if (getRazorpayConstructor()) return Promise.resolve(true)
  if (razorpayScriptPromise) return razorpayScriptPromise

  razorpayScriptPromise = new Promise((resolve) => {
    const script = document.createElement("script")
    script.src = "https://checkout.razorpay.com/v1/checkout.js"
    script.async = true
    script.onload = () => resolve(Boolean(getRazorpayConstructor()))
    script.onerror = () => {
      razorpayScriptPromise = null
      resolve(false)
    }
    document.body.appendChild(script)
  })
  return razorpayScriptPromise
}

export function BillingSettingsCard() {
  const { data: session } = useSession()
  const [summary, setSummary] = useState<BillingSummaryResponse | null>(null)
  const [provider, setProvider] = useState<BillingProvider>("razorpay")
  const [loading, setLoading] = useState(true)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    kind: "success" | "error"
    text: string
  } | null>(null)

  async function loadBilling() {
    setLoading(true)
    try {
      const res = await fetch("/api/billing/portal", { cache: "no-store" })
      const data = (await res.json().catch(() => null)) as
        | (BillingSummaryResponse & { error?: string })
        | null
      if (!res.ok || !data || data.error) {
        setMessage({
          kind: "error",
          text: data?.error ?? "Unable to load your billing details right now.",
        })
        return
      }
      setSummary(data)
      const stripeReady = Boolean(data.providers?.stripe?.configured)
      const preferred = data.subscription.provider ?? data.defaultProvider
      setProvider(preferred === "stripe" && !stripeReady ? "razorpay" : preferred)
    } catch {
      setMessage({
        kind: "error",
        text: "Network error while loading billing settings.",
      })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadBilling()
  }, [])

  async function handleCheckout(planId: Exclude<PlanId, "free">) {
    setMessage(null)
    setBusyAction(`checkout:${planId}`)
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, provider }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        checkout?: {
          url: string
          mode: "test" | "live"
          executionMode: "live_api" | "mock"
          razorpayCheckout?: RazorpaySubscriptionCheckoutConfig
        }
        error?: string
      }
      if (!res.ok || !payload.checkout) {
        setMessage({
          kind: "error",
          text: payload.error ?? "Unable to start checkout. Please try again.",
        })
        return
      }

      if (payload.checkout.executionMode === "mock") {
        setMessage({
          kind: "success",
          text: `Test checkout session created for ${planId === "pro_studio" ? "Pro Studio" : "Creator"} via ${provider === "razorpay" ? "Razorpay (INR)" : "Stripe (USD)"}. No card was charged.`,
        })
        return
      }

      if (provider === "razorpay" && payload.checkout.razorpayCheckout) {
        const sdkLoaded = await loadRazorpayCheckoutScript()
        const RazorpayCtor = getRazorpayConstructor()
        if (sdkLoaded && RazorpayCtor) {
          const rzpConfig = payload.checkout.razorpayCheckout
          const planLabel = planId === "pro_studio" ? "Pro Studio" : "Creator"
          const rzp = new RazorpayCtor({
            key: rzpConfig.keyId,
            subscription_id: rzpConfig.subscriptionId,
            name: "PermaRelay",
            description: `${planLabel} Plan (Monthly AutoPay)`,
            prefill: rzpConfig.prefill,
            theme: { color: "#10b981" },
            handler: () => {
              setMessage({
                kind: "success",
                text: `Your ${planLabel} subscription mandate was authorized. Refreshing your plan limits...`,
              })
              void loadBilling()
            },
          })
          rzp.open()
          return
        }
      }

      window.location.href = payload.checkout.url
    } catch {
      setMessage({
        kind: "error",
        text: "Network error while starting checkout.",
      })
    } finally {
      setBusyAction(null)
    }
  }

  async function handlePortal() {
    setMessage(null)
    setBusyAction("portal")
    try {
      const res = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "portal", provider }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        portal?: { url: string; executionMode: "live_api" | "mock" }
        error?: string
      }
      if (!res.ok || !payload.portal) {
        setMessage({
          kind: "error",
          text: payload.error ?? "Unable to open the billing portal.",
        })
        return
      }
      if (payload.portal.executionMode === "mock") {
        setMessage({
          kind: "success",
          text: "Billing portal preview is ready in Test Mode.",
        })
        return
      }
      window.location.href = payload.portal.url
    } catch {
      setMessage({
        kind: "error",
        text: "Network error while opening billing portal.",
      })
    } finally {
      setBusyAction(null)
    }
  }

  async function handleCancel() {
    setMessage(null)
    setBusyAction("cancel")
    try {
      const res = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", immediate: false }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        canceled?: boolean
        summary?: BillingSummaryResponse
        error?: string
      }
      if (!res.ok || !payload.canceled) {
        setMessage({
          kind: "error",
          text: payload.error ?? "Unable to cancel your subscription right now.",
        })
        return
      }
      if (payload.summary) {
        setSummary(payload.summary)
      }
      setMessage({
        kind: "success",
        text: "Your subscription is set to end at the close of the current billing period. Your videos and channels stay safe.",
      })
    } catch {
      setMessage({
        kind: "error",
        text: "Network error while canceling your subscription.",
      })
    } finally {
      setBusyAction(null)
    }
  }

  if (loading) {
    return (
      <Card className="border-zinc-800 bg-zinc-950/80 text-zinc-100">
        <CardContent className="flex items-center gap-2 py-10 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading billing details...
        </CardContent>
      </Card>
    )
  }

  if (!summary) {
    return (
      <Card className="border-zinc-800 bg-zinc-950/80 text-zinc-100">
        <CardContent className="py-8 text-sm text-red-400">
          {message?.text ?? "Billing details are currently unavailable."}
        </CardContent>
      </Card>
    )
  }

  const badge = statusLabel(
    summary.subscription.status,
    summary.subscription.cancelAtPeriodEnd,
  )
  const isPaidPlan = summary.subscription.planId !== "free"
  const canCancel =
    isPaidPlan &&
    summary.subscription.status !== "canceled" &&
    !summary.subscription.cancelAtPeriodEnd

  return (
    <div className="space-y-6">
      <Card className="border-zinc-800 bg-zinc-950/90 text-zinc-100 shadow-lg">
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-2 text-xl text-white">
                <CreditCard className="h-5 w-5 text-emerald-400" />
                {summary.subscription.planName} Plan
              </CardTitle>
              <Badge variant={badge.variant}>{badge.label}</Badge>
              {summary.mode === "test" ? (
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 text-amber-300"
                >
                  <FlaskConical className="mr-1 h-3 w-3" />
                  Test Mode
                </Badge>
              ) : null}
            </div>
            <CardDescription className="text-zinc-400">
              Manage your subscription, currency, and broadcasting limits. Your existing videos
              are always preserved if you change plans.
            </CardDescription>
            {session?.user?.email ? (
              <p className="text-xs text-zinc-400">
                Billed to:{" "}
                <span className="font-mono text-zinc-200">{session.user.email}</span>
              </p>
            ) : null}
          </div>

          {summary.providers.stripe.configured ? (
            <div
              className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-1"
              role="group"
              aria-label="Payment provider and currency"
            >
              <button
                type="button"
                onClick={() => setProvider("razorpay")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  provider === "razorpay"
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                INR (₹)
              </button>
              <button
                type="button"
                onClick={() => setProvider("stripe")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  provider === "stripe"
                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                USD ($)
              </button>
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-6">
          {summary.subscription.isGracePeriod ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Your paid features remain active until{" "}
                <strong>{formatRenewalDate(summary.subscription.currentPeriodEnd)}</strong>. Update
                your payment method to avoid interruption.
              </span>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3.5">
              <p className="text-xs text-zinc-400">Next Renewal</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-white">
                <CalendarClock className="h-4 w-4 text-zinc-400" />
                {formatRenewalDate(summary.subscription.currentPeriodEnd)}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3.5">
              <p className="text-xs text-zinc-400">24/7 Channels</p>
              <p className="mt-1 text-sm font-semibold tabular-nums text-white">
                {summary.quotas.maxConcurrentChannels} concurrent
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3.5">
              <p className="text-xs text-zinc-400">Media Library</p>
              <p className="mt-1 text-sm font-semibold tabular-nums text-white">
                {summary.quotas.maxVideos} videos &middot;{" "}
                {formatStorageBytes(summary.quotas.storageQuotaBytes)}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3.5">
              <p className="text-xs text-zinc-400">Destinations</p>
              <p className="mt-1 text-sm font-semibold tabular-nums text-white">
                Up to {summary.quotas.maxMultistreamDestinations}
              </p>
            </div>
          </div>

          {message ? (
            <div
              role={message.kind === "error" ? "alert" : "status"}
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                message.kind === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-red-500/40 bg-red-500/10 text-red-200"
              }`}
            >
              {message.text}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            {isPaidPlan ? (
              <Button
                variant="outline"
                onClick={handlePortal}
                disabled={busyAction !== null}
                className="border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800"
              >
                {busyAction === "portal" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <ExternalLink className="mr-2 h-4 w-4" />
                )}
                Manage Billing
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                variant="ghost"
                onClick={handleCancel}
                disabled={busyAction !== null}
                className="text-zinc-400 hover:bg-red-950/40 hover:text-red-300"
              >
                {busyAction === "cancel" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                Cancel at Renewal
              </Button>
            ) : null}
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5" />
              {provider === "razorpay" ? "UPI AutoPay, cards & netbanking" : "Global cards"}
            </span>
          </div>

          {provider === "razorpay" ? (
            <p className="rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5 text-xs text-zinc-400">
              RBI recurring-payment (AutoPay) rules require both an email address and a mobile
              number for 24-hour pre-debit alerts. Your PermaRelay account email is prefilled
              automatically; enter your mobile number once during Razorpay mandate setup.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {summary.plans.map((plan) => {
          const isCurrent = summary.subscription.planId === plan.id
          const priceLabel = provider === "razorpay" ? plan.inrDisplay : plan.usdDisplay
          const isPaid = plan.id !== "free"

          return (
            <Card
              key={plan.id}
              className={`flex flex-col border ${
                isCurrent
                  ? "border-emerald-500/60 bg-zinc-900/90"
                  : "border-zinc-800 bg-zinc-950/80"
              } text-zinc-100`}
            >
              <CardHeader className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-1.5 text-lg text-white">
                    {plan.id === "pro_studio" ? (
                      <Sparkles className="h-4 w-4 text-emerald-400" />
                    ) : null}
                    {plan.name}
                  </CardTitle>
                  {isCurrent ? <Badge variant="default">Current</Badge> : null}
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-bold tracking-tight text-white">
                    {priceLabel}
                  </span>
                  <span className="text-xs text-zinc-400">/ month</span>
                </div>
                <CardDescription className="text-xs text-zinc-400">
                  {plan.tagline}
                </CardDescription>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col justify-between gap-6">
                <ul className="space-y-2 text-xs text-zinc-300">
                  {plan.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                {isCurrent ? (
                  <Button disabled variant="outline" className="w-full border-zinc-700">
                    Current Plan
                  </Button>
                ) : isPaid ? (
                  <Button
                    onClick={() => handleCheckout(plan.id as Exclude<PlanId, "free">)}
                    disabled={busyAction !== null}
                    className="w-full bg-emerald-600 text-white hover:bg-emerald-500"
                  >
                    {busyAction === `checkout:${plan.id}` ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Upgrade to {plan.name}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    disabled
                    className="w-full border-zinc-800 text-zinc-500"
                  >
                    Included Free
                  </Button>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
