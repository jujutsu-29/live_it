import { type NextRequest, NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { callWorker } from "@/lib/worker-client"

interface DeleteVideoBody {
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

    let body: DeleteVideoBody
    try {
      body = (await request.json()) as DeleteVideoBody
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
        { error: "You do not have permission to delete this video" },
        { status: 403 },
      )
    }

    if (video.status === "streaming") {
      return NextResponse.json(
        { error: "Stop the active broadcast before deleting this video." },
        { status: 409 },
      )
    }

    const workerRes = await callWorker("/delete-video", {
      id: video.id,
      userId,
    })

    if (!workerRes.ok) {
      return NextResponse.json(
        { error: workerRes.error || "Failed to delete video" },
        { status: workerRes.status >= 400 ? workerRes.status : 502 },
      )
    }

    return NextResponse.json(
      {
        success: true,
        id: video.id,
        message: "Video deleted successfully",
      },
      { status: 200 },
    )
  } catch (error) {
    console.error("Delete video route error:", error)
    return NextResponse.json(
      { error: "Unable to delete video. Please try again." },
      { status: 500 },
    )
  }
}
