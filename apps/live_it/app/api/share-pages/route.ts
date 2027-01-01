import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  canRemoveBranding,
  getPlanEntitlements,
  resolvePlanIdFromRecord,
} from "@/lib/growth/plans"
import {
  createSharePageSchema,
  getGrowthUserPlanDelegate,
  getSharePageDelegate,
  getStreamReminderDelegate,
  serializeSharePage,
} from "@/lib/growth/share-page"

export const dynamic = "force-dynamic"

async function resolveCurrentPlanId(userId: string) {
  const userDelegate = getGrowthUserPlanDelegate(db)
  if (!userDelegate) return "free" as const
  try {
    const user = await userDelegate.findUnique({
      where: { id: userId },
      select: { id: true },
    })
    return resolvePlanIdFromRecord(user)
  } catch {
    return "free" as const
  }
}

export async function GET() {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const planId = await resolveCurrentPlanId(userId)
  const entitlements = getPlanEntitlements(planId)
  const sharePages = getSharePageDelegate(db)
  const reminders = getStreamReminderDelegate(db)

  if (!sharePages) {
    return NextResponse.json({
      pages: [],
      plan: entitlements,
      storageReady: false,
    })
  }

  try {
    const rows = await sharePages.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
    })

    const pages = await Promise.all(
      rows.map(async (row) => {
        const count = reminders
          ? await reminders.count({ where: { sharePageId: row.id } }).catch(() => 0)
          : (row.reminderCount ?? 0)
        return serializeSharePage(row, count)
      }),
    )

    return NextResponse.json({
      pages,
      plan: entitlements,
      storageReady: true,
    })
  } catch {
    return NextResponse.json(
      { error: "Share pages are temporarily unavailable." },
      { status: 503 },
    )
  }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const sharePages = getSharePageDelegate(db)
  if (!sharePages) {
    return NextResponse.json(
      { error: "Share pages are not yet initialized in this environment." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => null)
  const parsed = createSharePageSchema.safeParse(body)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    return NextResponse.json(
      { error: firstIssue?.message ?? "Invalid share page details." },
      { status: 400 },
    )
  }

  const planId = await resolveCurrentPlanId(userId)
  if (parsed.data.hideBranding && !canRemoveBranding(planId)) {
    return NextResponse.json(
      {
        error: "Upgrade to Creator or Pro Studio to hide PermaRelay branding on watch pages.",
        code: "PLAN_BRANDING_LOCKED",
      },
      { status: 403 },
    )
  }

  try {
    const existing = await sharePages.findUnique({ where: { slug: parsed.data.slug } })
    if (existing) {
      return NextResponse.json(
        { error: "That watch page link is already taken. Try another slug." },
        { status: 409 },
      )
    }

    const created = await sharePages.create({
      data: {
        userId,
        slug: parsed.data.slug,
        title: parsed.data.title,
        description: parsed.data.description || null,
        scheduledAt: new Date(parsed.data.scheduledAt),
        durationMinutes: parsed.data.durationMinutes,
        isPublished: parsed.data.isPublished,
        hideBranding: canRemoveBranding(planId) ? parsed.data.hideBranding : false,
        streamUrl: parsed.data.streamUrl || null,
      },
    })

    return NextResponse.json(
      { page: serializeSharePage(created, 0) },
      { status: 201 },
    )
  } catch {
    return NextResponse.json(
      { error: "Unable to create share page right now." },
      { status: 500 },
    )
  }
}
