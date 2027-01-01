import type {
  TranscriptSearchResult,
  TranscriptSegment,
  YouTubeChapter,
  YouTubeMetadataDraft,
} from "./types"

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "you",
  "your",
  "from",
  "are",
  "was",
  "were",
  "have",
  "has",
  "had",
  "not",
  "but",
  "what",
  "all",
  "can",
  "will",
  "just",
  "about",
  "into",
  "more",
  "when",
  "they",
  "them",
  "their",
  "there",
  "here",
  "been",
  "some",
  "very",
  "like",
  "also",
  "only",
  "over",
  "then",
  "than",
  "our",
  "out",
  "how",
  "why",
  "who",
  "which",
  "would",
  "could",
  "should",
  "going",
  "really",
  "thing",
  "things",
  "today",
  "video",
  "stream",
  "live",
])

function pad2(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(2, "0")
}

function pad3(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(3, "0")
}

function splitSeconds(rawSeconds: number): {
  hours: number
  minutes: number
  seconds: number
  millis: number
} {
  const safe = Number.isFinite(rawSeconds) ? Math.max(0, rawSeconds) : 0
  const totalMillis = Math.round(safe * 1000)
  const hours = Math.floor(totalMillis / 3_600_000)
  const minutes = Math.floor((totalMillis % 3_600_000) / 60_000)
  const seconds = Math.floor((totalMillis % 60_000) / 1000)
  const millis = totalMillis % 1000
  return { hours, minutes, seconds, millis }
}

/**
 * Formats seconds as SubRip timestamp `HH:MM:SS,mmm`.
 */
export function formatSrtTimestamp(seconds: number): string {
  const { hours, minutes, seconds: secs, millis } = splitSeconds(seconds)
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)},${pad3(millis)}`
}

/**
 * Formats seconds as WebVTT timestamp `HH:MM:SS.mmm`.
 */
export function formatVttTimestamp(seconds: number): string {
  const { hours, minutes, seconds: secs, millis } = splitSeconds(seconds)
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)}.${pad3(millis)}`
}

/**
 * Formats seconds as YouTube chapter timestamp `MM:SS` or `H:MM:SS`.
 */
export function formatChapterTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(secs)}`
  }
  return `${pad2(minutes)}:${pad2(secs)}`
}

function cleanCueText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\s+/g, " ").trim()
}

/**
 * Normalizes, validates, and chronologically sorts transcript segments.
 */
export function normalizeSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  return segments
    .map((seg, idx) => {
      const startSec = Number.isFinite(seg.startSec) ? Math.max(0, Number(seg.startSec)) : 0
      const rawEnd = Number.isFinite(seg.endSec) ? Number(seg.endSec) : startSec + 3
      const endSec = Math.max(startSec + 0.1, rawEnd)
      const text = cleanCueText(String(seg.text ?? ""))
      const speaker = seg.speaker ? cleanCueText(String(seg.speaker)) : undefined
      return {
        id: seg.id ?? `seg-${idx + 1}`,
        startSec: Number(startSec.toFixed(3)),
        endSec: Number(endSec.toFixed(3)),
        text,
        ...(speaker ? { speaker } : {}),
      }
    })
    .filter((seg) => seg.text.length > 0)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec)
}

export function buildFullText(segments: TranscriptSegment[]): string {
  return normalizeSegments(segments)
    .map((seg) => seg.text)
    .join(" ")
}

/**
 * Exports timestamped transcript segments to standards-compliant `.srt` format.
 */
export function exportTranscriptToSrt(
  segments: TranscriptSegment[],
  options: { includeSpeaker?: boolean } = {},
): string {
  const normalized = normalizeSegments(segments)
  if (normalized.length === 0) return ""

  const includeSpeaker = options.includeSpeaker ?? true
  const blocks = normalized.map((seg, idx) => {
    const start = formatSrtTimestamp(seg.startSec)
    const end = formatSrtTimestamp(seg.endSec)
    const prefix = includeSpeaker && seg.speaker ? `${seg.speaker}: ` : ""
    return `${idx + 1}\n${start} --> ${end}\n${prefix}${seg.text}`
  })

  return `${blocks.join("\n\n")}\n`
}

/**
 * Exports timestamped transcript segments to standards-compliant `.vtt` (WebVTT) format.
 */
export function exportTranscriptToVtt(
  segments: TranscriptSegment[],
  options: { includeSpeaker?: boolean; headerNote?: string } = {},
): string {
  const normalized = normalizeSegments(segments)
  const includeSpeaker = options.includeSpeaker ?? true
  const headerLines = ["WEBVTT"]
  if (options.headerNote?.trim()) {
    headerLines.push("", `NOTE ${cleanCueText(options.headerNote)}`)
  }

  if (normalized.length === 0) {
    return `${headerLines.join("\n")}\n`
  }

  const cues = normalized.map((seg, idx) => {
    const start = formatVttTimestamp(seg.startSec)
    const end = formatVttTimestamp(seg.endSec)
    const body =
      includeSpeaker && seg.speaker
        ? `<v ${seg.speaker}>${seg.text}</v>`
        : seg.text
    return `${idx + 1}\n${start} --> ${end}\n${body}`
  })

  return `${headerLines.join("\n")}\n\n${cues.join("\n\n")}\n`
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Full-text search across transcript segments (case-insensitive, supports multi-term queries).
 */
export function searchTranscript(
  segments: TranscriptSegment[],
  query: string,
): TranscriptSearchResult[] {
  const normalized = normalizeSegments(segments)
  const trimmed = query.trim()
  if (!trimmed) return []

  const terms = trimmed
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 0)

  const results: TranscriptSearchResult[] = []

  normalized.forEach((segment, index) => {
    const haystack = `${segment.speaker ?? ""} ${segment.text}`.toLowerCase()
    let matchCount = 0
    for (const term of terms) {
      const regex = new RegExp(escapeRegExp(term), "gi")
      const matches = haystack.match(regex)
      if (matches) {
        matchCount += matches.length
      }
    }

    if (matchCount > 0) {
      const snippet =
        segment.text.length > 140
          ? `${segment.text.slice(0, 137).trimEnd()}...`
          : segment.text
      results.push({
        segment,
        index,
        matchCount,
        snippet,
      })
    }
  })

  return results.sort((a, b) => b.matchCount - a.matchCount || a.index - b.index)
}

/**
 * Deterministic fallback transcript generator used when no external speech-to-text
 * file/API transcript is attached yet, so creators can preview captions, chapters,
 * and highlight clip suggestions immediately.
 */
export function generateDeterministicTranscript(input: {
  title: string
  description?: string | null
  durationSec?: number | null
}): TranscriptSegment[] {
  const title = cleanCueText(input.title || "Untitled Broadcast")
  const desc = cleanCueText(input.description ?? "")
  const durationSec = Math.max(60, Math.min(7200, Math.round(input.durationSec ?? 180)))

  const seedLines = [
    `Welcome everyone! Today we are breaking down ${title} and sharing the exact workflow.`,
    desc
      ? `Here is the key focus for this session: ${desc.slice(0, 120)}.`
      : `Stick around until the end because the biggest tip comes right after the live walkthrough.`,
    `What is the number one mistake creators make when starting with ${title}? Usually skipping the setup.`,
    `Step 1 is keeping your core message crystal clear before you hit go live.`,
    `Notice how changing just 2 settings immediately improved retention by 35% in our last run.`,
    `Let's walk through a real example so you can apply this straight to your next broadcast!`,
    `If you are wondering how to keep viewers engaged during long segments, try switching visuals every 30 seconds.`,
    `Here is the secret: turn your strongest 45-second insight into a vertical highlight clip right after the show.`,
    `Thank you so much for watching! Drop your questions below and subscribe for the next live session.`,
  ]

  const count = seedLines.length
  const step = Math.max(8, Math.floor(durationSec / count))

  return seedLines.map((text, idx) => {
    const startSec = idx * step
    const endSec = idx === count - 1 ? Math.max(startSec + 6, durationSec) : startSec + Math.max(6, step - 1)
    return {
      id: `seg-${idx + 1}`,
      startSec,
      endSec,
      text,
      speaker: "Host",
    }
  })
}

function extractTopKeywords(text: string, limit = 8): string[] {
  const counts = new Map<string, number>()
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))

  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1)
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word]) => word)
}

function summarizeChapterTitle(text: string, fallbackIndex: number): string {
  const cleaned = cleanCueText(text)
    .replace(/^welcome everyone[!.,\s]*/i, "")
    .replace(/^here is (?:the )?/i, "")
    .replace(/^let's /i, "")
  const words = cleaned.split(/\s+/).filter(Boolean).slice(0, 6)
  if (words.length === 0) return `Section ${fallbackIndex + 1}`
  const raw = words.join(" ").replace(/[.,!?;:]+$/g, "")
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

function buildChaptersFromSegments(segments: TranscriptSegment[], maxChapters = 6): YouTubeChapter[] {
  const normalized = normalizeSegments(segments)
  if (normalized.length === 0) {
    return [{ startSec: 0, timestamp: "00:00", title: "Introduction" }]
  }

  const total = normalized.length
  const targetCount = Math.min(maxChapters, Math.max(1, Math.min(total, 5)))
  const chapters: YouTubeChapter[] = []

  for (let i = 0; i < targetCount; i += 1) {
    const idx = i === 0 ? 0 : Math.floor((i * total) / targetCount)
    const seg = normalized[Math.min(idx, total - 1)]!
    const startSec = i === 0 ? 0 : Math.floor(seg.startSec)
    const title = i === 0 ? "Introduction" : summarizeChapterTitle(seg.text, i)
    if (chapters.length > 0 && chapters[chapters.length - 1]!.startSec === startSec) {
      continue
    }
    chapters.push({
      startSec,
      timestamp: formatChapterTimestamp(startSec),
      title,
    })
  }

  return chapters
}

function buildDeterministicMetadataDraft(input: {
  title: string
  description?: string | null
  segments: TranscriptSegment[]
}): YouTubeMetadataDraft {
  const baseTitle = cleanCueText(input.title || "Live Broadcast Replay")
  const normalized = normalizeSegments(input.segments)
  const fullText = buildFullText(normalized)
  const keywords = extractTopKeywords(`${baseTitle} ${input.description ?? ""} ${fullText}`, 8)
  const chapters = buildChaptersFromSegments(normalized, 6)

  const titles = [
    baseTitle.length <= 70 ? baseTitle : `${baseTitle.slice(0, 67).trimEnd()}...`,
    `How to Master ${baseTitle.replace(/[?!.]+$/g, "")} (Full Breakdown)`,
    `${baseTitle.replace(/[?!.]+$/g, "")} — Key Takeaways & Highlights`,
  ].map((t) => (t.length > 100 ? `${t.slice(0, 97).trimEnd()}...` : t))

  const summary = input.description?.trim()
    ? cleanCueText(input.description)
    : normalized.length > 0
      ? normalized
          .slice(0, 2)
          .map((s) => s.text)
          .join(" ")
      : `Watch the full replay of ${baseTitle}.`

  const chapterBlock = chapters.map((c) => `${c.timestamp} ${c.title}`).join("\n")
  const tagLine = keywords.slice(0, 5).map((k) => `#${k.replace(/[^a-z0-9]/gi, "")}`).join(" ")

  const description = [
    summary,
    "",
    "Chapters:",
    chapterBlock,
    "",
    "Subscribe for more live sessions, breakdowns, and creator highlights.",
    tagLine ? `\n${tagLine}` : "",
  ]
    .join("\n")
    .trim()

  const tags = Array.from(
    new Set([
      ...keywords,
      "livestream",
      "creator tips",
      "highlights",
    ]),
  ).slice(0, 12)

  return {
    titles,
    description,
    tags,
    chapters,
    provider: "deterministic",
    generatedAt: new Date().toISOString(),
  }
}

function parseAiJsonMetadata(rawText: string): {
  titles: string[]
  description: string
  tags: string[]
  chapters: Array<{ startSec: number; title: string }>
} | null {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim()

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>
    const titles = Array.isArray(parsed.titles)
      ? parsed.titles.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 5)
      : []
    const description = typeof parsed.description === "string" ? parsed.description.trim() : ""
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0).slice(0, 15)
      : []
    const chapters = Array.isArray(parsed.chapters)
      ? parsed.chapters
          .map((item) => {
            if (!item || typeof item !== "object") return null
            const rec = item as Record<string, unknown>
            const startSec = Number(rec.startSec)
            const title = typeof rec.title === "string" ? rec.title.trim() : ""
            if (!Number.isFinite(startSec) || startSec < 0 || !title) return null
            return { startSec: Math.floor(startSec), title }
          })
          .filter((item): item is { startSec: number; title: string } => item !== null)
      : []

    if (titles.length === 0 || !description) return null
    return { titles, description, tags, chapters }
  } catch {
    return null
  }
}

/**
 * Generates a one-click YouTube metadata draft (titles, description, tags, chapters).
 * Uses Gemini API (`GEMINI_API_KEY`) or OpenAI API (`OPENAI_API_KEY`) when configured,
 * and falls back cleanly to a deterministic transcript-driven generator otherwise.
 */
export async function generateYouTubeMetadataDraft(input: {
  title: string
  description?: string | null
  segments: TranscriptSegment[]
  env?: Record<string, string | undefined>
  fetchImpl?: typeof fetch
}): Promise<YouTubeMetadataDraft> {
  const env = input.env ?? (typeof process !== "undefined" ? process.env : {})
  const fetchFn = input.fetchImpl ?? globalThis.fetch
  const fallback = buildDeterministicMetadataDraft(input)

  const geminiKey = env.GEMINI_API_KEY?.trim()
  const openaiKey = env.OPENAI_API_KEY?.trim()

  if (!fetchFn || (!geminiKey && !openaiKey)) {
    return fallback
  }

  const transcriptExcerpt = normalizeSegments(input.segments)
    .slice(0, 80)
    .map((s) => `[${formatChapterTimestamp(s.startSec)}] ${s.text}`)
    .join("\n")

  const prompt = [
    "Generate YouTube publishing metadata as strict JSON only.",
    'Schema: {"titles": string[], "description": string, "tags": string[], "chapters": [{"startSec": number, "title": string}]}',
    "Rules: 3 punchy titles under 90 chars, engaging description, 8-12 concise tags, chapters starting at startSec 0.",
    `Original title: ${input.title}`,
    input.description ? `Original description: ${input.description}` : "",
    transcriptExcerpt ? `Transcript:\n${transcriptExcerpt}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")

  if (geminiKey) {
    try {
      const model = env.GEMINI_MODEL?.trim() || "gemini-2.0-flash"
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`
      const res = await fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.4,
          },
        }),
      })
      if (res.ok) {
        const payload = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? ""
        const parsed = parseAiJsonMetadata(text)
        if (parsed) {
          const chapters =
            parsed.chapters.length > 0
              ? parsed.chapters.map((c) => ({
                  startSec: c.startSec,
                  timestamp: formatChapterTimestamp(c.startSec),
                  title: c.title,
                }))
              : fallback.chapters
          return {
            titles: parsed.titles,
            description: parsed.description,
            tags: parsed.tags.length > 0 ? parsed.tags : fallback.tags,
            chapters,
            provider: "gemini",
            generatedAt: new Date().toISOString(),
          }
        }
      }
    } catch {
      // Fall through to OpenAI or deterministic generator
    }
  }

  if (openaiKey) {
    try {
      const model = env.OPENAI_MODEL?.trim() || "gpt-4o-mini"
      const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: "You are a YouTube growth strategist. Reply with valid JSON only.",
            },
            { role: "user", content: prompt },
          ],
        }),
      })
      if (res.ok) {
        const payload = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>
        }
        const text = payload.choices?.[0]?.message?.content ?? ""
        const parsed = parseAiJsonMetadata(text)
        if (parsed) {
          const chapters =
            parsed.chapters.length > 0
              ? parsed.chapters.map((c) => ({
                  startSec: c.startSec,
                  timestamp: formatChapterTimestamp(c.startSec),
                  title: c.title,
                }))
              : fallback.chapters
          return {
            titles: parsed.titles,
            description: parsed.description,
            tags: parsed.tags.length > 0 ? parsed.tags : fallback.tags,
            chapters,
            provider: "openai",
            generatedAt: new Date().toISOString(),
          }
        }
      }
    } catch {
      // Fall through to deterministic generator
    }
  }

  return fallback
}
