import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  buildFullText,
  exportTranscriptToSrt,
  exportTranscriptToVtt,
  generateDeterministicTranscript,
  normalizeSegments,
  searchTranscript,
} from "@/lib/ai/captions"
import type {
  AiPostProdDbAdapter,
  TranscriptSegment,
  VideoTranscriptRecord,
} from "@/lib/ai/types"

export const dynamic = "force-dynamic"

const SegmentSchema = z.object({
  id: z.string().max(80).optional(),
  startSec: z.number().finite().min(0).max(86400),
  endSec: z.number().finite().min(0).max(86400),
  text: z.string().min(1).max(2000),
  speaker: z.string().max(120).optional(),
})

const PostTranscriptSchema = z.object({
  action: z.enum(["generate", "save"]).default("generate"),
  language: z.string().min(2).max(16).default("en"),
  segments: z.array(SegmentSchema).max(5000).optional(),
})

function safeFilename(title: string, ext: "srt" | "vtt"): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
  return `${slug || "captions"}.${ext}`
}

function parseSegmentsJson(raw: unknown): TranscriptSegment[] {
  if (!Array.isArray(raw)) return []
  return normalizeSegments(
    raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        id: typeof item.id === "string" ? item.id : `seg-${idx + 1}`,
        startSec: Number(item.startSec ?? 0),
        endSec: Number(item.endSec ?? 3),
        text: typeof item.text === "string" ? item.text : "",
        ...(typeof item.speaker === "string" && item.speaker.trim()
          ? { speaker: item.speaker.trim() }
          : {}),
      })),
  )
}

function toRecord(row: {
  id: string
  videoId: string
  userId: string
  language: string
  source: string
  segments: unknown
  fullText: string
  durationSec: number
  createdAt: Date | string
  updatedAt: Date | string
}): VideoTranscriptRecord {
  const segments = parseSegmentsJson(row.segments)
  return {
    id: row.id,
    videoId: row.videoId,
    userId: row.userId,
    language: row.language,
    source:
      row.source === "ai" || row.source === "captions" || row.source === "manual"
        ? row.source
        : "generated",
    segments,
    fullText: row.fullText || buildFullText(segments),
    durationSec: row.durationSec,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const video = await db.video.findFirst({
    where: { id, userId },
    select: { id: true, title: true, description: true, duration: true },
  })
  if (!video) {
    return NextResponse.json({ error: "Video not found" }, { status: 404 })
  }

  const adapter = db as unknown as AiPostProdDbAdapter
  let transcript: VideoTranscriptRecord | null = null
  let persisted = false

  if (adapter.videoTranscript) {
    try {
      const row = await adapter.videoTranscript.findFirst({
        where: { videoId: video.id, userId },
        orderBy: { updatedAt: "desc" },
      })
      if (row) {
        transcript = toRecord(row)
        persisted = true
      }
    } catch {
      // Schema migration may not be applied yet; fall through gracefully.
    }
  }

  if (!transcript) {
    const generated = generateDeterministicTranscript({
      title: video.title,
      description: video.description,
      durationSec: video.duration,
    })
    const now = new Date().toISOString()
    transcript = {
      id: `preview-${video.id}`,
      videoId: video.id,
      userId,
      language: "en",
      source: "generated",
      segments: generated,
      fullText: buildFullText(generated),
      durationSec: generated[generated.length - 1]?.endSec ?? video.duration ?? 0,
      createdAt: now,
      updatedAt: now,
    }
  }

  const format = request.nextUrl.searchParams.get("format")?.toLowerCase()
  if (format === "srt") {
    const body = exportTranscriptToSrt(transcript.segments)
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/x-subrip; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFilename(video.title, "srt")}"`,
        "Cache-Control": "no-store",
      },
    })
  }

  if (format === "vtt") {
    const body = exportTranscriptToVtt(transcript.segments, {
      headerNote: video.title,
    })
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFilename(video.title, "vtt")}"`,
        "Cache-Control": "no-store",
      },
    })
  }

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? ""
  const matches = query ? searchTranscript(transcript.segments, query) : []

  return NextResponse.json({
    video: {
      id: video.id,
      title: video.title,
      durationSec: video.duration ?? transcript.durationSec,
    },
    transcript,
    query: query || null,
    matches,
    persisted,
  })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const video = await db.video.findFirst({
    where: { id, userId },
    select: { id: true, title: true, description: true, duration: true },
  })
  if (!video) {
    return NextResponse.json({ error: "Video not found" }, { status: 404 })
  }

  let rawBody: unknown = {}
  try {
    rawBody = await request.json()
  } catch {
    rawBody = {}
  }

  const parsed = PostTranscriptSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid transcript payload", details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { action, language, segments: providedSegments } = parsed.data
  const segments =
    providedSegments && providedSegments.length > 0
      ? normalizeSegments(providedSegments)
      : generateDeterministicTranscript({
          title: video.title,
          description: video.description,
          durationSec: video.duration,
        })

  const fullText = buildFullText(segments)
  const durationSec = Math.round(
    segments[segments.length - 1]?.endSec ?? video.duration ?? 0,
  )
  const source = action === "save" && providedSegments?.length ? "manual" : "generated"

  const adapter = db as unknown as AiPostProdDbAdapter
  if (adapter.videoTranscript) {
    try {
      const saved = await adapter.videoTranscript.upsert({
        where: { videoId: video.id },
        create: {
          videoId: video.id,
          userId,
          language,
          source,
          segments,
          fullText,
          durationSec,
        },
        update: {
          language,
          source,
          segments,
          fullText,
          durationSec,
        },
      })
      return NextResponse.json(
        { transcript: toRecord(saved), persisted: true },
        { status: 200 },
      )
    } catch {
      // Migration may not be applied yet; return unsaved generated transcript cleanly.
    }
  }

  const now = new Date().toISOString()
  const fallbackRecord: VideoTranscriptRecord = {
    id: `preview-${video.id}`,
    videoId: video.id,
    userId,
    language,
    source,
    segments,
    fullText,
    durationSec,
    createdAt: now,
    updatedAt: now,
  }

  return NextResponse.json(
    { transcript: fallbackRecord, persisted: false },
    { status: 200 },
  )
}
