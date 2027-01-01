import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import {
  detectWebhookProvider,
  getWebhookSecret,
  normalizeRazorpayWebhookEvent,
  normalizeStripeWebhookEvent,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from "@/lib/billing/providers"
import {
  applyNormalizedBillingEvent,
  createPrismaBillingStore,
} from "@/lib/billing/subscriptions"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  const provider = detectWebhookProvider(req.headers)
  if (!provider) {
    return NextResponse.json(
      { error: "Unsupported or missing webhook signature header." },
      { status: 400 },
    )
  }

  const rawBody = await req.text()
  if (!rawBody) {
    return NextResponse.json({ error: "Empty webhook payload." }, { status: 400 })
  }

  const secret = getWebhookSecret(provider)
  const verification =
    provider === "razorpay"
      ? verifyRazorpayWebhookSignature({
          payload: rawBody,
          signatureHeader: req.headers.get("x-razorpay-signature"),
          secret,
        })
      : verifyStripeWebhookSignature({
          payload: rawBody,
          signatureHeader: req.headers.get("stripe-signature"),
          secret,
        })

  if (!verification.ok) {
    const status = secret ? 401 : 503
    return NextResponse.json({ error: verification.error }, { status })
  }

  let parsedPayload: Record<string, unknown>
  try {
    parsedPayload = JSON.parse(rawBody) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON webhook payload." }, { status: 400 })
  }

  const normalized =
    provider === "razorpay"
      ? normalizeRazorpayWebhookEvent(
          rawBody,
          parsedPayload,
          process.env,
          req.headers.get("x-razorpay-event-id"),
        )
      : normalizeStripeWebhookEvent(rawBody, parsedPayload, process.env)

  if (!normalized) {
    return NextResponse.json({ received: true, handled: false, ignored: true })
  }

  const store = createPrismaBillingStore(db)
  if (!store.storageReady) {
    return NextResponse.json(
      {
        error: "Billing webhook storage is not yet initialized in this environment.",
      },
      { status: 503 },
    )
  }

  try {
    const result = await applyNormalizedBillingEvent(normalized, store)
    return NextResponse.json({ received: true, ...result })
  } catch {
    return NextResponse.json(
      { error: "Failed to process billing webhook event." },
      { status: 500 },
    )
  }
}
