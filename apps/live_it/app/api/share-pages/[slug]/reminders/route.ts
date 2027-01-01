import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import {
  createReminderSchema,
  getSharePageDelegate,
  getStreamReminderDelegate,
  normalizeSlug,
} from "@/lib/growth/share-page"
import { sendSharePageReminderEmail } from "@/lib/growth/reminder-email"

export const dynamic = "force-dynamic"

export async function POST(
  req: Request,
  context: { params: { slug: string } },
) {
  const slug = normalizeSlug(context.params.slug ?? "")
  if (!slug) {
    return NextResponse.json({ error: "Invalid watch page link." }, { status: 400 })
  }

  const body = await req.json().catch(() => null)
  const parsed = createReminderSchema.safeParse(body)
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]
    return NextResponse.json(
      { error: firstIssue?.message ?? "Please enter a valid email address." },
      { status: 400 },
    )
  }

  const sharePages = getSharePageDelegate(db)
  const reminders = getStreamReminderDelegate(db)
  if (!sharePages || !reminders) {
    return NextResponse.json(
      { error: "Reminders are temporarily unavailable." },
      { status: 503 },
    )
  }

  try {
    const page = await sharePages.findFirst({
      where: { slug, isPublished: true },
    })
    if (!page) {
      return NextResponse.json({ error: "Watch page not found." }, { status: 404 })
    }

    const existing = await reminders.findFirst({
      where: {
        sharePageId: page.id,
        email: parsed.data.email,
      },
    })

    if (existing) {
      const reminderCount = await reminders.count({ where: { sharePageId: page.id } })
      return NextResponse.json({
        ok: true,
        alreadyRegistered: true,
        email: parsed.data.email,
        reminderCount,
        message: "You are already on the reminder list for this stream.",
      })
    }

    await reminders.create({
      data: {
        sharePageId: page.id,
        email: parsed.data.email,
      },
    })

    const reminderCount = await reminders.count({ where: { sharePageId: page.id } })
    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") || new URL(req.url).origin
    const encodedSlug = encodeURIComponent(page.slug)
    const emailDelivery = await sendSharePageReminderEmail({
      to: parsed.data.email,
      title: page.title,
      scheduledAt: page.scheduledAt,
      durationMinutes: page.durationMinutes,
      watchUrl: `${origin}/watch/${encodedSlug}`,
      icsUrl: `${origin}/api/share-pages/${encodedSlug}/ics`,
    })

    return NextResponse.json(
      {
        ok: true,
        alreadyRegistered: false,
        email: parsed.data.email,
        reminderCount,
        emailDelivery,
        message: emailDelivery.sent
          ? "Reminder saved & confirmation email sent!"
          : "Reminder saved! Add to Calendar above so you don't miss it.",
      },
      { status: 201 },
    )
  } catch {
    return NextResponse.json(
      { error: "Unable to save your reminder right now." },
      { status: 500 },
    )
  }
}
