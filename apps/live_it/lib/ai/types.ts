export interface TranscriptSegment {
  id?: string
  startSec: number
  endSec: number
  text: string
  speaker?: string
}

export interface TranscriptSearchResult {
  segment: TranscriptSegment
  index: number
  matchCount: number
  snippet: string
}

export type TranscriptSource = "ai" | "captions" | "generated" | "manual"

export interface VideoTranscriptRecord {
  id: string
  videoId: string
  userId: string
  language: string
  source: TranscriptSource
  segments: TranscriptSegment[]
  fullText: string
  durationSec: number
  createdAt: string
  updatedAt: string
}

export interface YouTubeChapter {
  startSec: number
  timestamp: string
  title: string
}

export interface YouTubeMetadataDraft {
  titles: string[]
  description: string
  tags: string[]
  chapters: YouTubeChapter[]
  provider: "gemini" | "openai" | "deterministic"
  generatedAt: string
}

export type HighlightClipStatus =
  | "suggested"
  | "queued"
  | "rendering"
  | "ready"
  | "failed"

export interface HighlightClipCandidate {
  startSec: number
  endSec: number
  durationSec: number
  score: number
  hook: string
  reason: string
  transcriptSnippet: string
  captions: TranscriptSegment[]
}

export interface HighlightClipRecord {
  id: string
  videoId: string
  userId: string
  title: string
  startSec: number
  endSec: number
  durationSec: number
  score: number
  aspectRatio: "9:16"
  width: number
  height: number
  burnCaptions: boolean
  status: HighlightClipStatus
  outputKey?: string | null
  outputUrl?: string | null
  reason?: string | null
  transcriptSnippet?: string | null
  createdAt: string
  updatedAt: string
}

export interface VerticalClipArgsResult {
  width: number
  height: number
  startSec: number
  endSec: number
  durationSec: number
  inputArgs: string[]
  filterComplex: string
  filterArgs: string[]
  videoCodecArgs: string[]
  audioCodecArgs: string[]
  outputArgs: string[]
  ffmpegArgs: string[]
}

/**
 * Typed Prisma delegate adapter for `VideoTranscript` so API routes compile
 * cleanly with `tsc --noEmit` before the schema migration is applied.
 */
export interface VideoTranscriptDelegate {
  findFirst: (args: {
    where: Record<string, unknown>
    orderBy?: Record<string, "asc" | "desc">
  }) => Promise<{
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
  } | null>
  upsert: (args: {
    where: Record<string, unknown>
    create: Record<string, unknown>
    update: Record<string, unknown>
  }) => Promise<{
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
  }>
}

/**
 * Typed Prisma delegate adapter for `HighlightClip` so API routes compile
 * cleanly with `tsc --noEmit` before the schema migration is applied.
 */
export interface HighlightClipDelegate {
  findMany: (args: {
    where: Record<string, unknown>
    orderBy?: Record<string, "asc" | "desc">
  }) => Promise<
    Array<{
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
    }>
  >
  create: (args: {
    data: Record<string, unknown>
  }) => Promise<{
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
  }>
}

export interface AiPostProdDbAdapter {
  videoTranscript?: VideoTranscriptDelegate
  highlightClip?: HighlightClipDelegate
}
