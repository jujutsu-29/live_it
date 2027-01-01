import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  generateDeterministicTranscript,
  generateYouTubeMetadataDraft,
  normalizeSegments,
} from "@/lib/ai/captions"
import { buildVerticalClipFfmpegArgs, selectHighlightClips } from "@/lib/ai/highlights"
import type {
  AiPostProdDbAdapter,
  HighlightClipRecord,
  HighlightClipStatus,
  TranscriptSegment,
} from "@/lib/ai/types"

export const dynamic = "force-dynamic"

const PostHighlightsSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("metadata"),
  }),
  z.object({
    action: z.literal("suggest"),
    minDurationSec: z.number().finite().min(15).max(60).optional(),
    maxDurationSec: z.number().finite().min(15).max(60).optional(),
    maxClips: z.number().int().min(1).max(10).optional(),
  }),
  z.object({
    action: z.literal("create_clip"),
    title: z.string().min(1).max(140),
    startSec: z.number().finite().min(0),
    endSec: z.number().finite().min(1),
    score: z.number().finite().min(0).max(100).optional(),
    burnCaptions: z.boolean().default(true),
    reason: z.string().max(240).optional(),
    transcriptSnippet: z.string().max(400).optional(),
  }),
])

function parseSegments(raw: unknown): TranscriptSegment[] {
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

function parseClipStatus(raw: string): HighlightClipStatus {
  if (
    raw === "suggested" ||
    raw === "queued" ||
    raw === "rendering" ||
    raw === "ready" ||
    raw === "failed"
  ) {
    return raw
  }
  return "queued"
}

function toClipRecord(row: {
  id: string
  videoId: string
  userId: string
  title: string
  startSec: number
  endSec: number
  durationSec: number
  score: number
  aspectRatio: string
  width: number
  height: number
  burnCaptions: boolean
  status: string
  outputKey?: string | null
  outputUrl?: string | null
  reason?: string | null
  transcriptSnippet?: string | null
  createdAt: Date | string
  updatedAt: Date | string
}): HighlightClipRecord {
  return {
    id: row.id,
    videoId: row.videoId,
    userId: row.userId,
    title: row.title,
    startSec: row.startSec,
    endSec: row.endSec,
    durationSec: row.durationSec,
    score: row.score,
    aspectRatio: "9:16",
    width: row.width,
    height: row.height,
    burnCaptions: row.burnCaptions,
    status: parseClipStatus(row.status),
    outputKey: row.outputKey ?? null,
    outputUrl: row.outputUrl ?? null,
    reason: row.reason ?? null,
    transcriptSnippet: row.transcriptSnippet ?? null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  }
}

async function loadVideoSegments(
  video: { id: string; title: string; description: string | null; duration: number | null },
  userId: string,
): Promise<{ segments: TranscriptSegment[]; hasPersistedTranscript: boolean }> {
  const adapter = db as unknown as AiPostProdDbAdapter
  if (adapter.videoTranscript) {
    try {
      const row = await adapter.videoTranscript.findFirst({
        where: { videoId: video.id, userId },
        orderBy: { updatedAt: "desc" },
      })
      if (row) {
        const parsed = parseSegments(row.segments)
        if (parsed.length > 0) {
          return { segments: parsed, hasPersistedTranscript: true }
        }
      }
    } catch {
      // Schema migration may not be applied yet.
    }
  }

  return {
    segments: generateDeterministicTranscript({
      title: video.title,
      description: video.description,
      durationSec: video.duration,
    }),
    hasPersistedTranscript: false,
  }
}

export async function GET(
  _request: NextRequest,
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

  const { segments, hasPersistedTranscript } = await loadVideoSegments(video, userId)
  const candidates = selectHighlightClips(segments, {
    minDurationSec: 15,
    maxDurationSec: 60,
    maxClips: 4,
  })

  const adapter = db as unknown as AiPostProdDbAdapter
  let clips: HighlightClipRecord[] = []
  let persisted = false

  if (adapter.highlightClip) {
    try {
      const rows = await adapter.highlightClip.findMany({
        where: { videoId: video.id, userId },
        orderBy: { createdAt: "desc" },
      })
      clips = rows.map(toClipRecord)
      persisted = true
    } catch {
      // Schema migration may not be applied yet.
    }
  }

  return NextResponse.json({
    video: {
      id: video.id,
      title: video.title,
      durationSec: video.duration ?? segments[segments.length - 1]?.endSec ?? 0,
    },
    hasTranscript: hasPersistedTranscript,
    candidates,
    clips,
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

  let rawBody: unknown
  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = PostHighlightsSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid highlights request", details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { segments } = await loadVideoSegments(video, userId)

  if (parsed.data.action === "metadata") {
    const metadata = await generateYouTubeMetadataDraft({
      title: video.title,
      description: video.description,
      segments,
    })
    return NextResponse.json({ metadata })
  }

  if (parsed.data.action === "suggest") {
    const candidates = selectHighlightClips(segments, {
      minDurationSec: parsed.data.minDurationSec ?? 15,
      maxDurationSec: parsed.data.maxDurationSec ?? 60,
      maxClips: parsed.data.maxClips ?? 4,
    })
    return NextResponse.json({ candidates })
  }

  const startSec = Math.max(0, parsed.data.startSec)
  const rawDuration = parsed.data.endSec - startSec
  if (rawDuration < 15 || rawDuration > 60) {
    return NextResponse.json(
      { error: "Highlight clip duration must be between 15 and 60 seconds" },
      { status: 400 },
    )
  }
  const endSec = Number((startSec + rawDuration).toFixed(2))
  const durationSec = Number(rawDuration.toFixed(2))

  const relativeCaptions: TranscriptSegment[] = segments
    .filter((seg) => seg.endSec > startSec && seg.startSec < endSec)
    .map((seg, idx) => ({
      id: seg.id ?? `clip-cap-${idx + 1}`,
      startSec: Number(Math.max(0, seg.startSec - startSec).toFixed(3)),
      endSec: Number(Math.min(durationSec, Math.max(0.2, seg.endSec - startSec)).toFixed(3)),
      text: seg.text,
      ...(seg.speaker ? { speaker: seg.speaker } : {}),
    }))

  // Validate and prepare deterministic 9:16 render spec without exposing server paths in UI response.
  const renderSpec = buildVerticalClipFfmpegArgs({
    inputPath: "input.mp4",
    outputPath: "clip-9x16.mp4",
    startSec,
    endSec,
    width: 1080,
    height: 1920,
    burnCaptions: parsed.data.burnCaptions,
    captions: relativeCaptions,
  })

  const score = Math.round(parsed.data.score ?? 80)
  const adapter = db as unknown as AiPostProdDbAdapter

  if (adapter.highlightClip) {
    try {
      const created = await adapter.highlightClip.create({
        data: {
          videoId: video.id,
          userId,
          title: parsed.data.title.trim(),
          startSec,
          endSec,
          durationSec,
          score,
          aspectRatio: "9:16",
          width: renderSpec.width,
          height: renderSpec.height,
          burnCaptions: parsed.data.burnCaptions,
          status: "queued",
          reason: parsed.data.reason ?? null,
          transcriptSnippet: parsed.data.transcriptSnippet ?? null,
        },
      })
      return NextResponse.json(
        {
          clip: toClipRecord(created),
          persisted: true,
        },
        { status: 201 },
      )
    } catch {
      // Schema migration may not be applied yet; return preview clip record.
    }
  }

  const now = new Date().toISOString()
  const previewClip: HighlightClipRecord = {
    id: `clip-${Date.now()}`,
    videoId: video.id,
    userId,
    title: parsed.data.title.trim(),
    startSec,
    endSec,
    durationSec,
    score,
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    burnCaptions: parsed.data.burnCaptions,
    status: "queued",
    reason: parsed.data.reason ?? null,
    transcriptSnippet: parsed.data.transcriptSnippet ?? null,
    createdAt: now,
    updatedAt: now,
  }

  return NextResponse.json(
    {
      clip: previewClip,
      persisted: false,
    },
    { status: 201 },
  )
}
