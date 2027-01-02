import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"

export const dynamic = "force-dynamic"

const RECENT_FAILURE_WINDOW_MS = 30 * 60 * 1000
const DEFAULT_FAILURE_MESSAGE =
  "Your broadcast stopped unexpectedly. Check your destination settings or restart from Video Library."

export async function GET() {
  try {
    const session = await auth()
    const userId = session?.user?.id

    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      )
    }

    const videos = await db.video.findMany({
      where: {
        userId,
        status: "failed",
      },
      select: {
        id: true,
        title: true,
        live_stoppedAt: true,
        live_startedAt: true,
        addedDate: true,
      },
      orderBy: [{ live_stoppedAt: "desc" }, { addedDate: "desc" }],
      take: 5,
    })

    const cutoffMs = Date.now() - RECENT_FAILURE_WINDOW_MS
    const alerts = videos
      .map((video) => {
        const timestamp =
          video.live_stoppedAt ?? video.live_startedAt ?? video.addedDate
        const timestampMs = timestamp.getTime()
        if (timestampMs < cutoffMs) {
          return null
        }
        const timestampIso = timestamp.toISOString()
        return {
          id: `${video.id}:${timestampIso}`,
          videoId: video.id,
          title: video.title,
          failedAt: timestampIso,
          message: DEFAULT_FAILURE_MESSAGE,
        }
      })
      .filter((alert): alert is NonNullable<typeof alert> => alert !== null)

    return NextResponse.json({ alerts })
  } catch (error) {
    console.error("Stream alerts route error:", error)
    return NextResponse.json(
      { error: "Unable to load stream alerts." },
      { status: 500 },
    )
  }
}
