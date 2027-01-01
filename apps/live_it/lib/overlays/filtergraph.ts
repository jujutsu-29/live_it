import type {
  CountdownPosition,
  OverlayConfig,
  OverlayCorner,
  OverlayFontFamily,
  TickerSpeed,
} from "./types"

export interface FiltergraphBuildOptions {
  /** Target output width in pixels (default 1920). */
  width?: number
  /** Target output height in pixels (default 1080). */
  height?: number
  /** Optional local file path for a pre-downloaded watermark asset. Falls back to watermark.url. */
  watermarkPath?: string
  /** Optional runtime track title for playlist streams (overrides config.nowPlaying.trackTitle). */
  currentTrackTitle?: string
  /** Optional font file path override for FFmpeg drawtext (defaults to system DejaVu/Inter path). */
  fontFile?: string
}

export interface OverlayFiltergraphResult {
  /** True when at least one overlay layer is active and requires compositing. */
  enabled: boolean
  /** Complete -filter_complex expression, or null when disabled. */
  filterComplex: string | null
  /** Extra FFmpeg input arguments (e.g. ["-i", logoPath]) to place after the main video input. */
  inputArgs: string[]
  /** Filter and stream mapping arguments (["-filter_complex", ..., "-map", "[vout]", "-map", "0:a?"]). */
  filterArgs: string[]
  /** Combined convenience args ([...inputArgs, ...filterArgs]) when enabled, or [] when disabled. */
  ffmpegArgs: string[]
  /** Final composited video pad label (e.g. "[vout]"), or null when disabled. */
  videoOutputLabel: string | null
  /** True when video must be re-encoded (libx264) instead of stream-copied. */
  requiresReencode: boolean
}

const DEFAULT_WIDTH = 1920
const DEFAULT_HEIGHT = 1080
const EDGE_MARGIN = 32
const TICKER_HEIGHT = 48

const TICKER_SPEED_PX_PER_SEC: Record<TickerSpeed, number> = {
  slow: 70,
  medium: 120,
  fast: 190,
}

const FONT_FILE_MAP: Record<OverlayFontFamily, string> = {
  inter: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  geist: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  roboto: "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  montserrat: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  oswald: "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf",
  "jetbrains-mono": "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
}

/**
 * Escapes user-supplied text for safe inclusion inside an FFmpeg drawtext `text='...'` option.
 * Strips control characters, escapes filtergraph delimiters and single quotes, and escapes `%`
 * so static text cannot trigger drawtext expression expansion.
 */
export function escapeDrawtext(raw: string): string {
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
 * Converts a #RRGGBB hex color into an FFmpeg color literal with alpha (e.g. 0xe11d48@0.92).
 */
export function toFfmpegColor(hex: string, alpha = 1): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1).toLowerCase() : "e11d48"
  const clampedAlpha = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1))
  return clampedAlpha >= 1 ? `0x${clean}` : `0x${clean}@${clampedAlpha.toFixed(2)}`
}

/**
 * Computes FFmpeg overlay coordinates (x, y) for a watermark at one of the four frame corners.
 */
export function getWatermarkCoordinates(
  position: OverlayCorner,
  options?: { margin?: number; topOffset?: number; bottomOffset?: number },
): { x: string; y: string } {
  const margin = options?.margin ?? EDGE_MARGIN
  const topY = margin + (options?.topOffset ?? 0)
  const bottomOffset = margin + (options?.bottomOffset ?? 0)

  switch (position) {
    case "top-left":
      return { x: `${margin}`, y: `${topY}` }
    case "top-right":
      return { x: `main_w-overlay_w-${margin}`, y: `${topY}` }
    case "bottom-left":
      return { x: `${margin}`, y: `main_h-overlay_h-${bottomOffset}` }
    case "bottom-right":
      return { x: `main_w-overlay_w-${margin}`, y: `main_h-overlay_h-${bottomOffset}` }
  }
}

function getCountdownBox(
  position: CountdownPosition,
  width: number,
  height: number,
  topOffset: number,
  bottomOffset: number,
): { x: number; y: number; w: number; h: number } {
  const boxW = Math.round(width * 0.2)
  const boxH = 112

  switch (position) {
    case "center":
      return {
        x: Math.round((width - boxW) / 2),
        y: Math.round((height - boxH) / 2),
        w: boxW,
        h: boxH,
      }
    case "top-right":
      return {
        x: width - boxW - EDGE_MARGIN,
        y: EDGE_MARGIN + topOffset,
        w: boxW,
        h: boxH,
      }
    case "bottom-right":
      return {
        x: width - boxW - EDGE_MARGIN,
        y: height - boxH - EDGE_MARGIN - bottomOffset,
        w: boxW,
        h: boxH,
      }
  }
}

function resolveFontOption(fontFamily: OverlayFontFamily, fontFileOverride?: string): string {
  const path = fontFileOverride ?? FONT_FILE_MAP[fontFamily] ?? FONT_FILE_MAP.inter
  if (!path) return ""
  return `fontfile='${escapeDrawtext(path)}':`
}

/**
 * Generates an FFmpeg `-filter_complex` pipeline for the given OverlayConfig.
 * Returns a clean no-op result (`enabled: false`, `filterComplex: null`, `ffmpegArgs: []`)
 * when overlays are globally disabled or no individual layer has active content.
 */
export function buildOverlayFiltergraph(
  config: OverlayConfig | null | undefined,
  options: FiltergraphBuildOptions = {},
): OverlayFiltergraphResult {
  const noop: OverlayFiltergraphResult = {
    enabled: false,
    filterComplex: null,
    inputArgs: [],
    filterArgs: [],
    ffmpegArgs: [],
    videoOutputLabel: null,
    requiresReencode: false,
  }

  if (!config || !config.enabled) {
    return noop
  }

  const width = Math.max(320, Math.round(options.width ?? DEFAULT_WIDTH))
  const height = Math.max(180, Math.round(options.height ?? DEFAULT_HEIGHT))

  const watermarkSource = (options.watermarkPath ?? config.watermark.url ?? "").trim()
  const hasWatermark = Boolean(config.watermark.enabled && watermarkSource)

  const headline = config.lowerThird.headline.trim()
  const subtitle = config.lowerThird.subtitle.trim()
  const hasLowerThird = Boolean(config.lowerThird.enabled && (headline || subtitle))

  const activeTrackTitle = (options.currentTrackTitle ?? config.nowPlaying.trackTitle ?? "").trim()
  const nowPlayingPrefix = (config.nowPlaying.prefix || "NOW PLAYING").trim()
  const hasNowPlaying = Boolean(config.nowPlaying.enabled && activeTrackTitle)

  const countdownDuration = Math.max(
    10,
    Math.min(3600, Math.round(config.countdown.durationSeconds || 0)),
  )
  const hasCountdown = Boolean(config.countdown.enabled && countdownDuration > 0)

  const tickerText = config.ticker.text.trim()
  const hasTicker = Boolean(config.ticker.enabled && tickerText)

  if (!hasWatermark && !hasLowerThird && !hasNowPlaying && !hasCountdown && !hasTicker) {
    return noop
  }

  const accentHex = config.brand?.accentColor ?? "#e11d48"
  const accentColor = toFfmpegColor(accentHex, 1)
  const accentBadgeBg = toFfmpegColor(accentHex, 0.92)
  const fontOpt = resolveFontOption(config.brand?.fontFamily ?? "inter", options.fontFile)

  const topTickerOffset = hasTicker && config.ticker.position === "top" ? TICKER_HEIGHT : 0
  const bottomTickerOffset = hasTicker && config.ticker.position === "bottom" ? TICKER_HEIGHT : 0

  const chains: string[] = []
  const inputArgs: string[] = []
  let currentLabel = "[0:v]"
  let stepIndex = 0

  const nextLabel = (prefix: string): string => {
    stepIndex += 1
    return `[${prefix}${stepIndex}]`
  }

  // 1. Logo watermark overlay (uses input [1:v])
  if (hasWatermark) {
    inputArgs.push("-i", watermarkSource)
    const clampedScale = Math.max(0.05, Math.min(0.35, config.watermark.scale || 0.14))
    const clampedOpacity = Math.max(0.1, Math.min(1, config.watermark.opacity || 0.85))
    const targetLogoWidth = Math.max(32, Math.round(width * clampedScale))
    const coords = getWatermarkCoordinates(config.watermark.position, {
      margin: EDGE_MARGIN,
      topOffset: topTickerOffset,
      bottomOffset: bottomTickerOffset,
    })

    chains.push(
      `[1:v]scale=${targetLogoWidth}:-1,format=rgba,colorchannelmixer=aa=${clampedOpacity.toFixed(2)}[wm]`,
    )
    const out = nextLabel("v")
    chains.push(`${currentLabel}[wm]overlay=x=${coords.x}:y=${coords.y}:format=auto${out}`)
    currentLabel = out
  }

  // 2. Sequential drawbox / drawtext video filters
  const vfFilters: string[] = []

  // Lower-third banner
  if (hasLowerThird) {
    const cardW = Math.round(width * 0.36)
    const cardH = subtitle ? 92 : 62
    const cardX =
      config.lowerThird.position === "bottom-right"
        ? width - cardW - EDGE_MARGIN
        : EDGE_MARGIN
    const cardY = height - cardH - EDGE_MARGIN - bottomTickerOffset

    // Dark translucent card + left accent bar
    vfFilters.push(
      `drawbox=x=${cardX}:y=${cardY}:w=${cardW}:h=${cardH}:color=0x09090b@0.82:t=fill`,
    )
    vfFilters.push(
      `drawbox=x=${cardX}:y=${cardY}:w=8:h=${cardH}:color=${accentColor}:t=fill`,
    )

    if (headline) {
      vfFilters.push(
        `drawtext=${fontOpt}text='${escapeDrawtext(headline)}':expansion=none:fontcolor=white:fontsize=28:x=${cardX + 24}:y=${cardY + 16}`,
      )
    }
    if (subtitle) {
      vfFilters.push(
        `drawtext=${fontOpt}text='${escapeDrawtext(subtitle)}':expansion=none:fontcolor=0xd4d4d8:fontsize=19:x=${cardX + 24}:y=${cardY + 54}`,
      )
    }
  }

  // Dynamic "Now Playing" track/title badge
  if (hasNowPlaying) {
    const badgeW = Math.round(width * 0.28)
    const badgeH = 56
    const pos = config.nowPlaying.position
    const badgeX =
      pos === "top-right" || pos === "bottom-right"
        ? width - badgeW - EDGE_MARGIN
        : EDGE_MARGIN
    const badgeY =
      pos === "bottom-left" || pos === "bottom-right"
        ? height - badgeH - EDGE_MARGIN - bottomTickerOffset
        : EDGE_MARGIN + topTickerOffset

    vfFilters.push(
      `drawbox=x=${badgeX}:y=${badgeY}:w=${badgeW}:h=${badgeH}:color=0x09090b@0.80:t=fill`,
    )
    vfFilters.push(
      `drawbox=x=${badgeX}:y=${badgeY}:w=6:h=${badgeH}:color=${accentBadgeBg}:t=fill`,
    )
    vfFilters.push(
      `drawtext=${fontOpt}text='${escapeDrawtext(nowPlayingPrefix)}':expansion=none:fontcolor=${accentColor}:fontsize=13:x=${badgeX + 18}:y=${badgeY + 9}`,
    )
    vfFilters.push(
      `drawtext=${fontOpt}text='${escapeDrawtext(activeTrackTitle)}':expansion=none:fontcolor=white:fontsize=19:x=${badgeX + 18}:y=${badgeY + 28}`,
    )
  }

  // Pre-stream countdown timer (automatically hides once elapsed)
  if (hasCountdown) {
    const box = getCountdownBox(
      config.countdown.position,
      width,
      height,
      topTickerOffset,
      bottomTickerOffset,
    )
    const enableExpr = `lte(t\\,${countdownDuration})`
    const labelText = escapeDrawtext(config.countdown.label || "STARTING IN")
    const timerExpr = `%{eif\\:max(0\\,floor((${countdownDuration}-t)/60))\\:d\\:2}\\:%{eif\\:max(0\\,mod(floor(${countdownDuration}-t)\\,60))\\:d\\:2}`

    vfFilters.push(
      `drawbox=x=${box.x}:y=${box.y}:w=${box.w}:h=${box.h}:color=0x09090b@0.86:t=fill:enable='${enableExpr}'`,
    )
    vfFilters.push(
      `drawbox=x=${box.x}:y=${box.y}:w=${box.w}:h=4:color=${accentColor}:t=fill:enable='${enableExpr}'`,
    )
    vfFilters.push(
      `drawtext=${fontOpt}text='${labelText}':expansion=none:fontcolor=${accentColor}:fontsize=16:x=${box.x}+(${box.w}-text_w)/2:y=${box.y + 18}:enable='${enableExpr}'`,
    )
    vfFilters.push(
      `drawtext=${fontOpt}text='${timerExpr}':fontcolor=white:fontsize=46:x=${box.x}+(${box.w}-text_w)/2:y=${box.y + 46}:enable='${enableExpr}'`,
    )
  }

  // Scrolling ticker banner
  if (hasTicker) {
    const tickerY = config.ticker.position === "top" ? 0 : height - TICKER_HEIGHT
    const speedPx = TICKER_SPEED_PX_PER_SEC[config.ticker.speed] ?? TICKER_SPEED_PX_PER_SEC.medium
    const borderY = config.ticker.position === "top" ? TICKER_HEIGHT - 3 : tickerY

    vfFilters.push(
      `drawbox=x=0:y=${tickerY}:w=${width}:h=${TICKER_HEIGHT}:color=0x09090b@0.88:t=fill`,
    )
    vfFilters.push(
      `drawbox=x=0:y=${borderY}:w=${width}:h=3:color=${accentColor}:t=fill`,
    )
    vfFilters.push(
      `drawtext=${fontOpt}text='${escapeDrawtext(tickerText)}':expansion=none:fontcolor=white:fontsize=22:x=w-mod(t*${speedPx}\\,w+tw):y=${tickerY + 13}`,
    )
  }

  if (vfFilters.length > 0) {
    chains.push(`${currentLabel}${vfFilters.join(",")}[vout]`)
    currentLabel = "[vout]"
  } else {
    // Only watermark was active — alias final pad to [vout]
    const lastIdx = chains.length - 1
    chains[lastIdx] = chains[lastIdx]!.replace(/\[v\d+\]$/, "[vout]")
    currentLabel = "[vout]"
  }

  const filterComplex = chains.join(";")
  const filterArgs = ["-filter_complex", filterComplex, "-map", currentLabel, "-map", "0:a?"]

  return {
    enabled: true,
    filterComplex,
    inputArgs,
    filterArgs,
    ffmpegArgs: [...inputArgs, ...filterArgs],
    videoOutputLabel: currentLabel,
    requiresReencode: true,
  }
}
