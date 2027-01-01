import test from "node:test"
import assert from "node:assert/strict"
import {
  exportTranscriptToSrt,
  exportTranscriptToVtt,
  formatChapterTimestamp,
  formatSrtTimestamp,
  formatVttTimestamp,
  generateDeterministicTranscript,
  generateYouTubeMetadataDraft,
  searchTranscript,
} from "../captions.ts"
import {
  buildVerticalClipFfmpegArgs,
  escapeClipDrawtext,
  scoreSegmentEngagement,
  selectHighlightClips,
} from "../highlights.ts"

const SAMPLE_SEGMENTS = [
  {
    id: "s1",
    startSec: 0,
    endSec: 12,
    speaker: "Host",
    text: "Welcome everyone! Today we share the biggest tip for growing your live audience.",
  },
  {
    id: "s2",
    startSec: 12,
    endSec: 28,
    speaker: "Host",
    text: "What is the number one mistake creators make? Ignoring audio clarity during the first 30 seconds!",
  },
  {
    id: "s3",
    startSec: 28,
    endSec: 46,
    speaker: "Guest",
    text: "Step 1 is setting up a clean workflow so your retention jumps by 40% almost immediately.",
  },
  {
    id: "s4",
    startSec: 46,
    endSec: 65,
    speaker: "Host",
    text: "Um, uh, sort of, you know, we just wait around while things load slowly.",
  },
  {
    id: "s5",
    startSec: 65,
    endSec: 85,
    speaker: "Guest",
    text: "Here is the secret: never skip turning your best 45-second insight into a vertical clip!",
  },
  {
    id: "s6",
    startSec: 85,
    endSec: 105,
    speaker: "Host",
    text: "Step 2 is posting those vertical Shorts with crisp burned-in captions within one hour.",
  },
]

test("formatSrtTimestamp and formatVttTimestamp format hours, minutes, seconds, millis accurately", () => {
  assert.equal(formatSrtTimestamp(0), "00:00:00,000")
  assert.equal(formatSrtTimestamp(65.432), "00:01:05,432")
  assert.equal(formatSrtTimestamp(3661.007), "01:01:01,007")

  assert.equal(formatVttTimestamp(0), "00:00:00.000")
  assert.equal(formatVttTimestamp(65.432), "00:01:05.432")
  assert.equal(formatVttTimestamp(3661.007), "01:01:01.007")

  assert.equal(formatChapterTimestamp(0), "00:00")
  assert.equal(formatChapterTimestamp(125), "02:05")
  assert.equal(formatChapterTimestamp(3725), "1:02:05")
})

test("exportTranscriptToSrt produces standards-compliant SRT cues with speaker prefixes", () => {
  const srt = exportTranscriptToSrt(SAMPLE_SEGMENTS.slice(0, 2))
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:12,000\nHost: Welcome everyone!/m)
  assert.match(srt, /\n\n2\n00:00:12,000 --> 00:00:28,000\nHost: What is the number one mistake/m)
  assert.equal(srt.endsWith("\n"), true)

  const noSpeaker = exportTranscriptToSrt(SAMPLE_SEGMENTS.slice(0, 1), { includeSpeaker: false })
  assert.doesNotMatch(noSpeaker, /Host:/)
  assert.equal(exportTranscriptToSrt([]), "")
})

test("exportTranscriptToVtt produces valid WEBVTT output with optional NOTE header and voice tags", () => {
  const vtt = exportTranscriptToVtt(SAMPLE_SEGMENTS.slice(0, 2), { headerNote: "Creator Live Ep 1" })
  assert.equal(vtt.startsWith("WEBVTT\n\nNOTE Creator Live Ep 1\n\n"), true)
  assert.match(vtt, /00:00:00\.000 --> 00:00:12\.000\n<v Host>Welcome everyone!.*<\/v>/)
  assert.match(vtt, /00:00:12\.000 --> 00:00:28\.000\n<v Host>What is the number one mistake.*<\/v>/)

  const empty = exportTranscriptToVtt([])
  assert.equal(empty, "WEBVTT\n")
})

test("searchTranscript performs case-insensitive multi-term search and sorts by relevance", () => {
  const single = searchTranscript(SAMPLE_SEGMENTS, "vertical")
  assert.equal(single.length, 2)
  assert.equal(single[0].segment.id, "s5")
  assert.equal(single[1].segment.id, "s6")

  const multi = searchTranscript(SAMPLE_SEGMENTS, "step captions")
  assert.ok(multi.length >= 2)
  assert.equal(multi[0].segment.id, "s6")
  assert.equal(multi[0].matchCount, 2)

  assert.deepEqual(searchTranscript(SAMPLE_SEGMENTS, "   "), [])
  assert.deepEqual(searchTranscript(SAMPLE_SEGMENTS, "nonexistentwordxyz"), [])
})

test("generateDeterministicTranscript generates valid ordered segments spanning video duration", () => {
  const segs = generateDeterministicTranscript({
    title: "Live Streaming Masterclass",
    description: "Practical workflow for creators.",
    durationSec: 240,
  })
  assert.ok(segs.length >= 6)
  assert.equal(segs[0].startSec, 0)
  for (let i = 1; i < segs.length; i += 1) {
    assert.ok(segs[i].startSec >= segs[i - 1].startSec)
    assert.ok(segs[i].endSec > segs[i].startSec)
  }
})

test("generateYouTubeMetadataDraft uses deterministic fallback when API keys are absent", async () => {
  const draft = await generateYouTubeMetadataDraft({
    title: "Creator Growth Blueprint",
    description: "Step-by-step live replay.",
    segments: SAMPLE_SEGMENTS,
    env: {},
  })

  assert.equal(draft.provider, "deterministic")
  assert.ok(draft.titles.length >= 3)
  assert.ok(draft.description.includes("Chapters:"))
  assert.ok(draft.chapters.length >= 2)
  assert.equal(draft.chapters[0].timestamp, "00:00")
  assert.ok(draft.tags.length >= 3)
})

test("generateYouTubeMetadataDraft calls Gemini API when GEMINI_API_KEY is configured and falls back on error", async () => {
  let calledUrl = ""
  const mockGeminiDraft = await generateYouTubeMetadataDraft({
    title: "Creator Growth Blueprint",
    segments: SAMPLE_SEGMENTS,
    env: { GEMINI_API_KEY: "test-gemini-key" },
    fetchImpl: async (url) => {
      calledUrl = String(url)
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      titles: ["Double Your Live Retention in 60 Seconds"],
                      description: "Actionable tips from the stream.",
                      tags: ["streaming", "youtube", "shorts"],
                      chapters: [{ startSec: 0, title: "Opening Hook" }, { startSec: 28, title: "Retention Stats" }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      )
    },
  })

  assert.match(calledUrl, /generativelanguage\.googleapis\.com/)
  assert.equal(mockGeminiDraft.provider, "gemini")
  assert.equal(mockGeminiDraft.titles[0], "Double Your Live Retention in 60 Seconds")
  assert.equal(mockGeminiDraft.chapters[1].timestamp, "00:28")

  // Verify clean fallback when provider fails
  const fallback = await generateYouTubeMetadataDraft({
    title: "Creator Growth Blueprint",
    segments: SAMPLE_SEGMENTS,
    env: { GEMINI_API_KEY: "test-gemini-key" },
    fetchImpl: async () => new Response("error", { status: 500 }),
  })
  assert.equal(fallback.provider, "deterministic")
})

test("generateYouTubeMetadataDraft calls OpenAI API when OPENAI_API_KEY is configured", async () => {
  let calledUrl = ""
  const draft = await generateYouTubeMetadataDraft({
    title: "Creator Growth Blueprint",
    segments: SAMPLE_SEGMENTS,
    env: { OPENAI_API_KEY: "test-openai-key" },
    fetchImpl: async (url) => {
      calledUrl = String(url)
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  titles: ["3 Viral Clip Secrets From Our Live Show"],
                  description: "Full recap with timestamps.",
                  tags: ["clips", "captions", "live"],
                  chapters: [{ startSec: 0, title: "Intro" }],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      )
    },
  })

  assert.match(calledUrl, /api\.openai\.com\/v1\/chat\/completions/)
  assert.equal(draft.provider, "openai")
  assert.equal(draft.titles[0], "3 Viral Clip Secrets From Our Live Show")
})

test("scoreSegmentEngagement ranks hook/stat/action segments above filler segments", () => {
  const hookScore = scoreSegmentEngagement(SAMPLE_SEGMENTS[1])
  const fillerScore = scoreSegmentEngagement(SAMPLE_SEGMENTS[3])
  assert.ok(hookScore.score > fillerScore.score)
  assert.ok(hookScore.signals.length > 0)
})

test("selectHighlightClips returns non-overlapping 15-60s windows ranked by score with relative captions", () => {
  const clips = selectHighlightClips(SAMPLE_SEGMENTS, {
    minDurationSec: 15,
    maxDurationSec: 60,
    maxClips: 3,
    minGapSec: 2,
  })

  assert.ok(clips.length >= 1)
  assert.ok(clips.length <= 3)

  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i]
    assert.ok(clip.durationSec >= 15 && clip.durationSec <= 60, `duration ${clip.durationSec} out of bounds`)
    assert.ok(clip.score >= 10 && clip.score <= 100)
    assert.ok(clip.captions.length >= 1)
    assert.ok(clip.captions[0].startSec >= 0)
    assert.ok(clip.captions[clip.captions.length - 1].endSec <= clip.durationSec + 0.01)

    if (i > 0) {
      assert.ok(clips[i - 1].score >= clip.score)
    }
  }

  for (let i = 0; i < clips.length; i += 1) {
    for (let j = i + 1; j < clips.length; j += 1) {
      const a = clips[i]
      const b = clips[j]
      const overlaps = a.startSec < b.endSec && a.endSec > b.startSec
      assert.equal(overlaps, false, "selected highlight clips must not overlap")
    }
  }
})

test("escapeClipDrawtext escapes special FFmpeg filtergraph characters safely", () => {
  const raw = "50% Growth: Creator's [Guide]; A,B\\C\nNext\tLine\x00"
  assert.equal(
    escapeClipDrawtext(raw),
    "50%% Growth\\: Creator'\\''s \\[Guide\\]\\; A\\,B\\\\C Next Line",
  )
})

test("buildVerticalClipFfmpegArgs produces 9:16 1080x1920 crop and escaped burned-in caption args", () => {
  const spec = buildVerticalClipFfmpegArgs({
    inputPath: "/tmp/source.mp4",
    outputPath: "/tmp/highlight.mp4",
    startSec: 12,
    endSec: 42,
    burnCaptions: true,
    captions: [
      {
        startSec: 0,
        endSec: 5,
        text: "Wait: 100% of creators miss this [trick], don't skip it; A\\B",
      },
    ],
  })

  assert.equal(spec.width, 1080)
  assert.equal(spec.height, 1920)
  assert.equal(spec.durationSec, 30)
  assert.ok(spec.filterComplex.includes("scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1"))
  assert.ok(spec.filterComplex.includes("expansion=none"))
  assert.ok(spec.filterComplex.includes("100%%"))
  assert.ok(spec.filterComplex.includes("\\[trick\\]"))
  assert.ok(spec.filterComplex.includes("don'\\''t"))
  assert.ok(spec.filterComplex.includes("between(t\\,0.00\\,5.00)"))
  assert.deepEqual(spec.inputArgs, ["-y", "-ss", "12.000", "-i", "/tmp/source.mp4", "-t", "30.000"])
  assert.ok(spec.ffmpegArgs.includes("-movflags"))
  assert.ok(spec.ffmpegArgs.includes("+faststart"))
  assert.equal(spec.ffmpegArgs[spec.ffmpegArgs.length - 1], "/tmp/highlight.mp4")

  const noCaptions = buildVerticalClipFfmpegArgs({
    inputPath: "/tmp/source.mp4",
    outputPath: "/tmp/highlight-clean.mp4",
    startSec: 5,
    endSec: 25,
    burnCaptions: false,
    captions: SAMPLE_SEGMENTS.slice(0, 1),
  })
  assert.equal(noCaptions.filterComplex.includes("drawtext="), false)
})
