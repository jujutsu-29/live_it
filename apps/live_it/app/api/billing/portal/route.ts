import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  createPortalSession,
  getDefaultBillingProvider,
} from "@/lib/billing/providers"
import {
  cancelUserSubscription,
  createPrismaBillingStore,
  getSubscriptionSummaryForUser,
} from "@/lib/billing/subscriptions"
import { portalActionSchema } from "@/lib/billing/types"

export const dynamic = "force-dynamic"

function resolveOrigin(req: Request): string {
  const url = new URL(req.url)
  const forwardedProto = req.headers.get("x-forwarded-proto")
  const forwardedHost = req.headers.get("x-forwarded-host")
  if (forwardedProto && forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`
  }
  return url.origin
}

export async function GET() {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const store = createPrismaBillingStore(db)
    const summary = await getSubscriptionSummaryForUser(userId, store)
    return NextResponse.json(summary)
  } catch {
    return NextResponse.json(
      { error: "Unable to load billing details right now." },
      { status: 503 },
    )
  }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => ({}))
  const parsed = portalActionSchema.safeParse(body)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    return NextResponse.json(
      { error: firstIssue?.message ?? "Invalid billing action." },
      { status: 400 },
    )
  }

  const store = createPrismaBillingStore(db)
  const existing = store.storageReady
    ? await store.findSubscriptionByUserId(userId).catch(() => null)
    : null

  if (parsed.data.action === "cancel") {
    if (!store.storageReady) {
      return NextResponse.json(
        { error: "Subscription management is not yet initialized in this environment." },
        { status: 503 },
      )
    }
    if (!existing) {
      return NextResponse.json(
        { error: "No active paid subscription found to cancel." },
        { status: 404 },
      )
    }

    try {
      const result = await cancelUserSubscription(
        { userId, immediate: Boolean(parsed.data.immediate) },
        store,
      )
      if (!result.ok) {
        return NextResponse.json(
          { error: "Unable to cancel subscription with payment provider." },
          { status: 502 },
        )
      }
      const summary = await getSubscriptionSummaryForUser(userId, store)
      return NextResponse.json({
        canceled: true,
        executionMode: result.executionMode,
        summary,
      })
    } catch {
      return NextResponse.json(
        { error: "Unable to process cancellation right now." },
        { status: 500 },
      )
    }
  }

  const origin = resolveOrigin(req)
  const returnUrl = parsed.data.returnUrl ?? `${origin}/billing`
  const provider =
    parsed.data.provider ?? existing?.provider ?? getDefaultBillingProvider()

  try {
    const portal = await createPortalSession({
      userId,
      provider,
      providerCustomerId: existing?.providerCustomerId ?? null,
      providerSubscriptionId: existing?.providerSubscriptionId ?? null,
      returnUrl,
    })

    return NextResponse.json({ portal })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to open billing portal."
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
