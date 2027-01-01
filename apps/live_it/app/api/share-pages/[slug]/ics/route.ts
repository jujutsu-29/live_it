import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import {
  generateReminderIcs,
  getSharePageDelegate,
  normalizeSlug,
} from "@/lib/growth/share-page"

export const dynamic = "force-dynamic"

export async function GET(
  req: Request,
  context: { params: { slug: string } },
) {
  const slug = normalizeSlug(context.params.slug ?? "")
  if (!slug) {
    return NextResponse.json({ error: "Invalid watch page link." }, { status: 400 })
  }

  const sharePages = getSharePageDelegate(db)
  if (!sharePages) {
    return NextResponse.json(
      { error: "Calendar downloads are temporarily unavailable." },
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

    const origin = new URL(req.url).origin
    const watchUrl = `${origin}/watch/${page.slug}`
    const ics = generateReminderIcs({
      slug: page.slug,
      title: page.title,
      description: page.description,
      scheduledAt: page.scheduledAt,
      durationMinutes: page.durationMinutes,
      watchUrl,
    })

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${page.slug}.ics"`,
        "Cache-Control": "public, max-age=300",
      },
    })
  } catch {
    return NextResponse.json(
      { error: "Unable to generate calendar invite." },
      { status: 500 },
    )
  }
}
