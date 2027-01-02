import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { createCheckoutSession } from "@/lib/billing/providers"
import { checkoutRequestSchema } from "@/lib/billing/types"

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

export async function POST(req: Request) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await req.json().catch(() => null)
  const parsed = checkoutRequestSchema.safeParse(body)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    return NextResponse.json(
      { error: firstIssue?.message ?? "Invalid checkout request." },
      { status: 400 },
    )
  }

  const origin = resolveOrigin(req)
  const successUrl = parsed.data.successUrl ?? `${origin}/billing`
  const cancelUrl = parsed.data.cancelUrl ?? `${origin}/billing?checkout=canceled`

  try {
    const checkout = await createCheckoutSession({
      userId,
      userName: session.user?.name ?? null,
      userEmail: session.user?.email ?? null,
      userPhone: parsed.data.customerPhone ?? null,
      provider: parsed.data.provider,
      planId: parsed.data.planId,
      successUrl,
      cancelUrl,
    })

    return NextResponse.json({ checkout })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to start checkout session."
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
