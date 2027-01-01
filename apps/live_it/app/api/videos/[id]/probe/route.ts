import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { workerRequest } from "@/lib/worker-client"

export const dynamic = "force-dynamic"

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = (await auth())?.user
  if (!user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  try {
    const video = await db.video.findFirst({ where: { id, userId: user.id } })
    if (!video || video.userId !== user.id) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 })
    }
    const result = await workerRequest("/probe-video", { id: video.id, userId: user.id })
    return NextResponse.json(result.data, { status: result.status })
  } catch {
    return NextResponse.json({ error: "Probe unavailable" }, { status: 503 })
  }
}
