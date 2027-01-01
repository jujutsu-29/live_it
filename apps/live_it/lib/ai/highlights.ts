import type {
  HighlightClipCandidate,
  TranscriptSegment,
  VerticalClipArgsResult,
} from "./types"

function normalizeSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  return segments
    .map((seg, idx) => {
      const startSec = Number.isFinite(seg.startSec) ? Math.max(0, Number(seg.startSec)) : 0
      const rawEnd = Number.isFinite(seg.endSec) ? Number(seg.endSec) : startSec + 3
      const endSec = Math.max(startSec + 0.1, rawEnd)
      const text = String(seg.text ?? "").replace(/\s+/g, " ").trim()
      const speaker = seg.speaker ? String(seg.speaker).replace(/\s+/g, " ").trim() : undefined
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

const HOOK_PATTERNS: Array<{ regex: RegExp; weight: number; label: string }> = [
  { regex: /\b(secret|biggest tip|mistake|number one|game changer|pro tip)\b/i, weight: 22, label: "Strong hook phrase" },
  { regex: /\b(step \d+|first|second|third|exact workflow|how to)\b/i, weight: 16, label: "Actionable takeaway" },
  { regex: /\b(percent|%|\d+x|double|triple|million|thousand)\b/i, weight: 18, label: "Concrete stat or number" },
  { regex: /\b(never|always|must|stop doing|don't|actually|remember)\b/i, weight: 14, label: "High-conviction insight" },
]

const FILLER_REGEX = /\b(um+|uh+|er+|sort of|kind of|you know)\b/gi

/**
 * Escapes untrusted caption text for FFmpeg drawtext `text='...'` arguments.
 */
export function escapeClipDrawtext(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "'\\''")
    .replace(/:/g, "\\:")
    .replace(/%/g, "%%")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
}

/**
 * Scores an individual transcript segment for short-form engagement potential (0–100).
 */
export function scoreSegmentEngagement(segment: TranscriptSegment): {
  score: number
  signals: string[]
} {
  const text = segment.text.trim()
  if (!text) return { score: 0, signals: [] }

  let score = 20
  const signals: string[] = []

  for (const pattern of HOOK_PATTERNS) {
    if (pattern.regex.test(text)) {
      score += pattern.weight
      signals.push(pattern.label)
    }
  }

  if (text.includes("?")) {
    score += 12
    signals.push("Curiosity question")
  }
  if (text.includes("!")) {
    score += 10
    signals.push("High energy delivery")
  }

  const duration = Math.max(1, segment.endSec - segment.startSec)
  const words = text.split(/\s+/).filter(Boolean).length
  const wps = words / duration

  if (wps >= 2.0 && wps <= 3.8) {
    score += 10
    signals.push("Crisp pacing")
  } else if (wps < 0.8) {
    score -= 8
  }

  const fillerMatches = text.match(FILLER_REGEX)
  if (fillerMatches && fillerMatches.length >= 2) {
    score -= Math.min(18, fillerMatches.length * 5)
  }

  const clamped = Math.max(5, Math.min(100, Math.round(score)))
  return { score: clamped, signals }
}

/**
 * Selects top non-overlapping highlight clip windows (15–60s) from transcript segments.
 */
export function selectHighlightClips(
  segments: TranscriptSegment[],
  options: {
    minDurationSec?: number
    maxDurationSec?: number
    maxClips?: number
    minGapSec?: number
  } = {},
): HighlightClipCandidate[] {
  const normalized = normalizeSegments(segments)
  if (normalized.length === 0) return []

  const minDurationSec = Math.max(15, Math.min(60, Math.round(options.minDurationSec ?? 15)))
  const maxDurationSec = Math.max(minDurationSec, Math.min(60, Math.round(options.maxDurationSec ?? 60)))
  const maxClips = Math.max(1, Math.min(10, Math.round(options.maxClips ?? 4)))
  const minGapSec = Math.max(0, Number(options.minGapSec ?? 5))

  const totalEndSec = normalized[normalized.length - 1]!.endSec
  if (totalEndSec <= 0) return []

  const rawCandidates: HighlightClipCandidate[] = []

  for (let i = 0; i < normalized.length; i += 1) {
    const startSeg = normalized[i]!
    const windowStart = Math.max(0, startSeg.startSec)
    let windowEnd = startSeg.endSec
    let j = i

    while (j + 1 < normalized.length) {
      const next = normalized[j + 1]!
      const nextDur = next.endSec - windowStart
      if (nextDur > maxDurationSec) break
      windowEnd = next.endSec
      j += 1
      if (windowEnd - windowStart >= minDurationSec && j - i >= 1) {
        // Keep expanding while under ~45s if it fits inside maxDurationSec
        if (windowEnd - windowStart >= Math.min(45, maxDurationSec)) break
      }
    }

    let durationSec = windowEnd - windowStart
    if (durationSec < minDurationSec) {
      windowEnd = Math.min(totalEndSec, windowStart + minDurationSec)
      durationSec = windowEnd - windowStart
    }
    if (durationSec > maxDurationSec) {
      windowEnd = windowStart + maxDurationSec
      durationSec = maxDurationSec
    }

    if (durationSec < Math.min(minDurationSec, totalEndSec)) {
      continue
    }

    const windowSegments = normalized.filter(
      (seg) => seg.endSec > windowStart && seg.startSec < windowEnd,
    )
    if (windowSegments.length === 0) continue

    const scored = windowSegments.map((seg) => scoreSegmentEngagement(seg))
    const avgScore =
      scored.reduce((sum, item) => sum + item.score, 0) / scored.length
    const peakScore = Math.max(...scored.map((item) => item.score))
    const combinedScore = Math.max(
      10,
      Math.min(100, Math.round(peakScore * 0.65 + avgScore * 0.35)),
    )

    const allSignals = Array.from(new Set(scored.flatMap((s) => s.signals)))
    const leadHook = windowSegments[0]!.text
    const hook = leadHook.length > 76 ? `${leadHook.slice(0, 73).trimEnd()}...` : leadHook
    const transcriptSnippet = windowSegments
      .map((s) => s.text)
      .join(" ")
      .slice(0, 260)

    const captions: TranscriptSegment[] = windowSegments.map((seg, idx) => ({
      id: seg.id ?? `cap-${idx + 1}`,
      startSec: Number(Math.max(0, seg.startSec - windowStart).toFixed(3)),
      endSec: Number(Math.min(durationSec, Math.max(0.2, seg.endSec - windowStart)).toFixed(3)),
      text: seg.text,
      ...(seg.speaker ? { speaker: seg.speaker } : {}),
    }))

    rawCandidates.push({
      startSec: Number(windowStart.toFixed(2)),
      endSec: Number(windowEnd.toFixed(2)),
      durationSec: Number(durationSec.toFixed(2)),
      score: combinedScore,
      hook,
      reason:
        allSignals.length > 0
          ? allSignals.slice(0, 2).join(" · ")
          : "Balanced pacing and clear takeaway",
      transcriptSnippet,
      captions,
    })
  }

  rawCandidates.sort((a, b) => b.score - a.score || a.startSec - b.startSec)

  const selected: HighlightClipCandidate[] = []
  for (const candidate of rawCandidates) {
    if (selected.length >= maxClips) break
    const overlaps = selected.some(
      (picked) =>
        candidate.startSec < picked.endSec + minGapSec &&
        candidate.endSec > picked.startSec - minGapSec,
    )
    if (!overlaps) {
      selected.push(candidate)
    }
  }

  return selected
}

/**
 * Generates deterministic `9:16` vertical (1080x1920) crop + optional burned-in
 * caption FFmpeg arguments for a highlight clip window.
 */
export function buildVerticalClipFfmpegArgs(input: {
  inputPath: string
  outputPath: string
  startSec: number
  endSec: number
  width?: number
  height?: number
  captions?: TranscriptSegment[]
  burnCaptions?: boolean
  fontFile?: string
}): VerticalClipArgsResult {
  const width = Math.max(360, Math.round(input.width ?? 1080))
  const height = Math.max(640, Math.round(input.height ?? 1920))
  const startSec = Math.max(0, Number(input.startSec.toFixed(3)))
  const rawDuration = Math.max(1, input.endSec - startSec)
  const durationSec = Number(Math.min(60, rawDuration).toFixed(3))
  const endSec = Number((startSec + durationSec).toFixed(3))

  const baseScaleCrop = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`
  const filters: string[] = [baseScaleCrop]

  const burnCaptions = input.burnCaptions ?? true
  const fontFile = input.fontFile?.trim()
  const fontOpt = fontFile ? `fontfile='${escapeClipDrawtext(fontFile)}':` : ""

  if (burnCaptions && input.captions && input.captions.length > 0) {
    const captionY = Math.round(height * 0.78)
    const fontSize = Math.max(24, Math.round(width * 0.044))
    const normalized = normalizeSegments(input.captions)

    for (const cue of normalized) {
      const cueStart = Math.max(0, Math.min(durationSec, cue.startSec))
      const cueEnd = Math.max(cueStart + 0.1, Math.min(durationSec, cue.endSec))
      if (cueEnd <= cueStart) continue

      const clippedText =
        cue.text.length > 64 ? `${cue.text.slice(0, 61).trimEnd()}...` : cue.text
      const escaped = escapeClipDrawtext(clippedText)
      const enableExpr = `between(t\\,${cueStart.toFixed(2)}\\,${cueEnd.toFixed(2)})`

      filters.push(
        `drawtext=${fontOpt}text='${escaped}':expansion=none:fontcolor=white:fontsize=${fontSize}:box=1:boxcolor=0x09090b@0.72:boxborderw=14:x=(w-text_w)/2:y=${captionY}:enable='${enableExpr}'`,
      )
    }
  }

  const filterComplex = `[0:v]${filters.join(",")}[vout]`
  const inputArgs = [
    "-y",
    "-ss",
    startSec.toFixed(3),
    "-i",
    input.inputPath,
    "-t",
    durationSec.toFixed(3),
  ]
  const filterArgs = ["-filter_complex", filterComplex, "-map", "[vout]", "-map", "0:a?"]
  const videoCodecArgs = [
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "22",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "30",
  ]
  const audioCodecArgs = ["-c:a", "aac", "-b:a", "128k", "-ar", "48000"]
  const outputArgs = ["-movflags", "+faststart", input.outputPath]

  return {
    width,
    height,
    startSec,
    endSec,
    durationSec,
    inputArgs,
    filterComplex,
    filterArgs,
    videoCodecArgs,
    audioCodecArgs,
    outputArgs,
    ffmpegArgs: [...inputArgs, ...filterArgs, ...videoCodecArgs, ...audioCodecArgs, ...outputArgs],
  }
}
