import test from "node:test"
import assert from "node:assert/strict"
import {
  buildOverlayFiltergraph,
  escapeDrawtext,
  getWatermarkCoordinates,
  toFfmpegColor,
} from "./filtergraph.ts"

function baseConfig(overrides = {}) {
  return {
    enabled: true,
    brand: { accentColor: "#e11d48", fontFamily: "inter" },
    watermark: {
      enabled: false,
      url: "",
      position: "top-right",
      opacity: 0.85,
      scale: 0.14,
    },
    lowerThird: {
      enabled: false,
      headline: "",
      subtitle: "",
      position: "bottom-left",
    },
    nowPlaying: {
      enabled: false,
      prefix: "NOW PLAYING",
      trackTitle: "",
      position: "top-left",
    },
    countdown: {
      enabled: false,
      label: "STARTING IN",
      durationSeconds: 300,
      position: "center",
    },
    ticker: {
      enabled: false,
      text: "",
      speed: "medium",
      position: "bottom",
    },
    ...overrides,
  }
}

test("escapeDrawtext escapes special FFmpeg filtergraph characters and strips control chars", () => {
  const raw = "Live: 100% Creator's [Show]; A,B\\C\nNext\tLine\x00"
  const escaped = escapeDrawtext(raw)
  assert.equal(
    escaped,
    "Live\\: 100%% Creator'\\''s \\[Show\\]\\; A\\,B\\\\C Next Line",
  )
})

test("toFfmpegColor converts valid hex and falls back on invalid values", () => {
  assert.equal(toFfmpegColor("#38BDF8", 1), "0x38bdf8")
  assert.equal(toFfmpegColor("#38BDF8", 0.5), "0x38bdf8@0.50")
  assert.equal(toFfmpegColor("not-a-color", 0.8), "0xe11d48@0.80")
})

test("disabled state returns clean no-op when master toggle is off or no layers are active", () => {
  const masterOff = buildOverlayFiltergraph(
    baseConfig({
      enabled: false,
      lowerThird: { enabled: true, headline: "Should not render", subtitle: "", position: "bottom-left" },
    }),
  )
  assert.equal(masterOff.enabled, false)
  assert.equal(masterOff.filterComplex, null)
  assert.deepEqual(masterOff.inputArgs, [])
  assert.deepEqual(masterOff.filterArgs, [])
  assert.deepEqual(masterOff.ffmpegArgs, [])
  assert.equal(masterOff.requiresReencode, false)

  const emptyLayers = buildOverlayFiltergraph(baseConfig())
  assert.equal(emptyLayers.enabled, false)
  assert.equal(emptyLayers.filterComplex, null)
  assert.deepEqual(emptyLayers.ffmpegArgs, [])

  const nullConfig = buildOverlayFiltergraph(null)
  assert.equal(nullConfig.enabled, false)
})

test("watermark positions map accurately to all four corners with opacity and scale", () => {
  const corners = [
    ["top-left", { x: "32", y: "32" }],
    ["top-right", { x: "main_w-overlay_w-32", y: "32" }],
    ["bottom-left", { x: "32", y: "main_h-overlay_h-32" }],
    ["bottom-right", { x: "main_w-overlay_w-32", y: "main_h-overlay_h-32" }],
  ]

  for (const [corner, expected] of corners) {
    assert.deepEqual(getWatermarkCoordinates(corner), expected)
    const res = buildOverlayFiltergraph(
      baseConfig({
        watermark: {
          enabled: true,
          url: "https://cdn.example.com/logo.png",
          position: corner,
          opacity: 0.75,
          scale: 0.15,
        },
      }),
    )
    assert.equal(res.enabled, true)
    assert.equal(res.requiresReencode, true)
    assert.deepEqual(res.inputArgs, ["-i", "https://cdn.example.com/logo.png"])
    assert.ok(res.filterComplex?.includes("scale=288:-1,format=rgba,colorchannelmixer=aa=0.75[wm]"))
    assert.ok(res.filterComplex?.includes(`overlay=x=${expected.x}:y=${expected.y}:format=auto[vout]`))
    assert.deepEqual(res.filterArgs.slice(-4), ["-map", "[vout]", "-map", "0:a?"])
  }
})

test("lower-third banner renders escaped headline, subtitle, and accent bar", () => {
  const res = buildOverlayFiltergraph(
    baseConfig({
      brand: { accentColor: "#22c55e", fontFamily: "montserrat" },
      lowerThird: {
        enabled: true,
        headline: "Creator Q&A: Live!",
        subtitle: "Drop questions — 100% live",
        position: "bottom-left",
      },
    }),
  )

  assert.equal(res.enabled, true)
  assert.deepEqual(res.inputArgs, [])
  assert.ok(res.filterComplex?.includes("color=0x22c55e:t=fill"))
  assert.ok(res.filterComplex?.includes("text='Creator Q&A\\: Live!':expansion=none"))
  assert.ok(res.filterComplex?.includes("text='Drop questions — 100%% live':expansion=none"))
  assert.ok(res.filterComplex?.endsWith("[vout]"))
})

test("Now Playing badge supports runtime currentTrackTitle override for playlists", () => {
  const res = buildOverlayFiltergraph(
    baseConfig({
      nowPlaying: {
        enabled: true,
        prefix: "ON AIR",
        trackTitle: "Default Track",
        position: "top-left",
      },
    }),
    { currentTrackTitle: "Episode 42: Synthwave Mix" },
  )

  assert.equal(res.enabled, true)
  assert.ok(res.filterComplex?.includes("text='ON AIR':expansion=none"))
  assert.ok(res.filterComplex?.includes("text='Episode 42\\: Synthwave Mix':expansion=none"))
  assert.ok(!res.filterComplex?.includes("Default Track"))
})

test("countdown timer generates bounded enable expression and MM:SS timer formula", () => {
  const res = buildOverlayFiltergraph(
    baseConfig({
      countdown: {
        enabled: true,
        label: "SHOW STARTS IN",
        durationSeconds: 180,
        position: "center",
      },
    }),
  )

  assert.equal(res.enabled, true)
  assert.ok(res.filterComplex?.includes("enable='lte(t\\,180)'"))
  assert.ok(res.filterComplex?.includes("text='SHOW STARTS IN':expansion=none"))
  assert.ok(res.filterComplex?.includes("floor((180-t)/60)"))
})

test("scrolling ticker generates animated x expression and shifts bottom watermark upward", () => {
  const res = buildOverlayFiltergraph(
    baseConfig({
      watermark: {
        enabled: true,
        url: "https://cdn.example.com/mark.png",
        position: "bottom-right",
        opacity: 0.9,
        scale: 0.1,
      },
      ticker: {
        enabled: true,
        text: "Breaking: New episode every Friday at 8PM!",
        speed: "fast",
        position: "bottom",
      },
    }),
  )

  assert.equal(res.enabled, true)
  // Bottom watermark shifts up by 48px ticker height (32 + 48 = 80)
  assert.ok(res.filterComplex?.includes("overlay=x=main_w-overlay_w-32:y=main_h-overlay_h-80"))
  assert.ok(res.filterComplex?.includes("x=w-mod(t*190\\,w+tw)"))
  assert.ok(res.filterComplex?.includes("text='Breaking\\: New episode every Friday at 8PM!'"))
})
