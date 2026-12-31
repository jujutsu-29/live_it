import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube"

export const dynamic = "force-dynamic"

export async function POST() {
  const session = await auth()

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const userId = session.user.id

    await db.$transaction([
      db.account.deleteMany({
        where: {
          userId,
          provider: YOUTUBE_OAUTH_PROVIDER,
        },
      }),
      db.user.update({
        where: { id: userId },
        data: {
          youtubeUserName: null,
        },
      }),
    ])

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[youtube-oauth/disconnect] Failed to disconnect YouTube channel:", error)
    return NextResponse.json(
      { error: "Failed to disconnect YouTube channel" },
      { status: 500 },
    )
  }
}
