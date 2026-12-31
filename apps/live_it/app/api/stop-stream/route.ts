import { type NextRequest, NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { callWorker } from "@/lib/worker-client"

interface StopStreamBody {
  id?: string
  videoId?: string
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    const userId = session?.user?.id

    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      )
    }

    let body: StopStreamBody
    try {
      body = (await request.json()) as StopStreamBody
    } catch {
      return NextResponse.json(
        { error: "Invalid request payload" },
        { status: 400 },
      )
    }

    const videoId = (body.id ?? body.videoId ?? "").trim()
    if (!videoId) {
      return NextResponse.json(
        { error: "Video ID is required" },
        { status: 400 },
      )
    }

    const video = await db.video.findUnique({
      where: { id: videoId },
      select: {
        id: true,
        userId: true,
        status: true,
      },
    })

    if (!video) {
      return NextResponse.json(
        { error: "Video not found" },
        { status: 404 },
      )
    }

    if (video.userId !== userId) {
      return NextResponse.json(
        { error: "You do not have permission to stop this stream" },
        { status: 403 },
      )
    }

    const workerRes = await callWorker("/stop-stream", {
      id: video.id,
      userId,
    })

    if (!workerRes.ok) {
      return NextResponse.json(
        { error: workerRes.error || "Failed to stop broadcast" },
        { status: workerRes.status >= 400 ? workerRes.status : 502 },
      )
    }

    return NextResponse.json(
      {
        success: true,
        id: video.id,
        status: "stopped",
        message: "Stream stopped successfully",
      },
      { status: 200 },
    )
  } catch (error) {
    console.error("Stop stream route error:", error)
    return NextResponse.json(
      { error: "Unable to stop stream. Please try again." },
      { status: 500 },
    )
  }
}
