export type OverlayCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export type LowerThirdPosition = "bottom-left" | "bottom-right";
export type CountdownPosition = "center" | "top-right" | "bottom-right";
export type TickerPosition = "top" | "bottom";
export type TickerSpeed = "slow" | "medium" | "fast";
export type OverlayFontFamily =
  | "inter"
  | "geist"
  | "roboto"
  | "montserrat"
  | "oswald"
  | "jetbrains-mono";

export interface WorkerOverlayConfig {
  enabled: boolean;
  brand: {
    accentColor: string;
    fontFamily: OverlayFontFamily;
  };
  watermark: {
    enabled: boolean;
    url: string;
    position: OverlayCorner;
    opacity: number;
    scale: number;
  };
  lowerThird: {
    enabled: boolean;
    headline: string;
    subtitle: string;
    position: LowerThirdPosition;
  };
  nowPlaying: {
    enabled: boolean;
    prefix: string;
    trackTitle: string;
    position: OverlayCorner;
  };
  countdown: {
    enabled: boolean;
    label: string;
    durationSeconds: number;
    position: CountdownPosition;
  };
  ticker: {
    enabled: boolean;
    text: string;
    speed: TickerSpeed;
    position: TickerPosition;
  };
}

export interface WorkerFiltergraphOptions {
  width?: number;
  height?: number;
  /** Local filesystem path for a downloaded watermark image (preferred over remote URL). */
  watermarkPath?: string;
  /** Runtime track title override for playlist streams. */
  currentTrackTitle?: string;
  /** Optional font file path override. */
  fontFile?: string;
}

export interface WorkerFiltergraphResult {
  enabled: boolean;
  filterComplex: string | null;
  /** Extra input flags (e.g. ["-i", watermarkPath]) to place right after the primary `-i <file>`. */
  inputArgs: string[];
  /** Filter and stream mapping flags (`-filter_complex`, `-map [vout]`, `-map 0:a?`). */
  filterArgs: string[];
  /** Video encoder flags when compositing is active (libx264 superfast), or `["-c:v", "copy"]` when disabled. */
  videoCodecArgs: string[];
  /** Combined input + filter flags when enabled, or `[]` when disabled. */
  ffmpegArgs: string[];
  videoOutputLabel: string | null;
  requiresReencode: boolean;
}

const DEFAULT_WIDTH = 1920;
const DEFAULT_HEIGHT = 1080;
const EDGE_MARGIN = 32;
const TICKER_HEIGHT = 48;

const TICKER_SPEED_PX_PER_SEC: Record<TickerSpeed, number> = {
  slow: 70,
  medium: 120,
  fast: 190,
};

const FONT_FILE_MAP: Record<OverlayFontFamily, string> = {
  inter: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  geist: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  roboto: "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  montserrat: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  oswald: "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf",
  "jetbrains-mono": "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
};

/**
 * Escapes untrusted text for FFmpeg drawtext `text='...'` arguments.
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
    .replace(/\]/g, "\\]");
}

export function toFfmpegColor(hex: string, alpha = 1): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1).toLowerCase() : "e11d48";
  const clamped = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  return clamped >= 1 ? `0x${clean}` : `0x${clean}@${clamped.toFixed(2)}`;
}

export function getWatermarkCoordinates(
  position: OverlayCorner,
  options?: { margin?: number; topOffset?: number; bottomOffset?: number },
): { x: string; y: string } {
  const margin = options?.margin ?? EDGE_MARGIN;
  const topY = margin + (options?.topOffset ?? 0);
  const bottomOffset = margin + (options?.bottomOffset ?? 0);

  switch (position) {
    case "top-left":
      return { x: `${margin}`, y: `${topY}` };
    case "top-right":
      return { x: `main_w-overlay_w-${margin}`, y: `${topY}` };
    case "bottom-left":
      return { x: `${margin}`, y: `main_h-overlay_h-${bottomOffset}` };
    case "bottom-right":
      return { x: `main_w-overlay_w-${margin}`, y: `main_h-overlay_h-${bottomOffset}` };
  }
}

function getCountdownBox(
  position: CountdownPosition,
  width: number,
  height: number,
  topOffset: number,
  bottomOffset: number,
): { x: number; y: number; w: number; h: number } {
  const boxW = Math.round(width * 0.2);
  const boxH = 112;

  switch (position) {
    case "center":
      return {
        x: Math.round((width - boxW) / 2),
        y: Math.round((height - boxH) / 2),
        w: boxW,
        h: boxH,
      };
    case "top-right":
      return {
        x: width - boxW - EDGE_MARGIN,
        y: EDGE_MARGIN + topOffset,
        w: boxW,
        h: boxH,
      };
    case "bottom-right":
      return {
        x: width - boxW - EDGE_MARGIN,
        y: height - boxH - EDGE_MARGIN - bottomOffset,
        w: boxW,
        h: boxH,
      };
  }
}

function resolveFontOption(fontFamily: OverlayFontFamily, fontFileOverride?: string): string {
  const path = fontFileOverride ?? FONT_FILE_MAP[fontFamily] ?? FONT_FILE_MAP.inter;
  if (!path) return "";
  return `fontfile='${escapeDrawtext(path)}':`;
}

/**
 * Builds cloud-composited FFmpeg overlay arguments for the worker pipeline.
 * Returns a zero-overhead no-op (`videoCodecArgs: ["-c:v", "copy"]`, `ffmpegArgs: []`)
 * when overlays are disabled or empty.
 */
export function buildWorkerOverlayFilters(
  config: WorkerOverlayConfig | null | undefined,
  options: WorkerFiltergraphOptions = {},
): WorkerFiltergraphResult {
  const noop: WorkerFiltergraphResult = {
    enabled: false,
    filterComplex: null,
    inputArgs: [],
    filterArgs: [],
    videoCodecArgs: ["-c:v", "copy"],
    ffmpegArgs: [],
    videoOutputLabel: null,
    requiresReencode: false,
  };

  if (!config || !config.enabled) {
    return noop;
  }

  const width = Math.max(320, Math.round(options.width ?? DEFAULT_WIDTH));
  const height = Math.max(180, Math.round(options.height ?? DEFAULT_HEIGHT));

  const watermarkSource = (options.watermarkPath ?? config.watermark.url ?? "").trim();
  const hasWatermark = Boolean(config.watermark.enabled && watermarkSource);

  const headline = config.lowerThird.headline.trim();
  const subtitle = config.lowerThird.subtitle.trim();
  const hasLowerThird = Boolean(config.lowerThird.enabled && (headline || subtitle));

  const activeTrackTitle = (options.currentTrackTitle ?? config.nowPlaying.trackTitle ?? "").trim();
  const nowPlayingPrefix = (config.nowPlaying.prefix || "NOW PLAYING").trim();
  const hasNowPlaying = Boolean(config.nowPlaying.enabled && activeTrackTitle);

  const countdownDuration = Math.max(
    10,
    Math.min(3600, Math.round(config.countdown.durationSeconds || 0)),
  );
  const hasCountdown = Boolean(config.countdown.enabled && countdownDuration > 0);

  const tickerText = config.ticker.text.trim();
  const hasTicker = Boolean(config.ticker.enabled && tickerText);

  if (!hasWatermark && !hasLowerThird && !hasNowPlaying && !hasCountdown && !hasTicker) {
    return noop;
  }

  const accentHex = config.brand?.accentColor ?? "#e11d48";
  const accentColor = toFfmpegColor(accentHex, 1);
  const accentBadgeBg = toFfmpegColor(accentHex, 0.92);
  const fontOpt = resolveFontOption(config.brand?.fontFamily ?? "inter", options.fontFile);

  const topTickerOffset = hasTicker && config.ticker.position === "top" ? TICKER_HEIGHT : 0;
  const bottomTickerOffset = hasTicker && config.ticker.position === "bottom" ? TICKER_HEIGHT : 0;

  const chains: string[] = [
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[vcanvas]`,
  ];
  const inputArgs: string[] = [];
  let currentLabel = "[vcanvas]";
  let stepIndex = 0;

  const nextLabel = (prefix: string): string => {
    stepIndex += 1;
    return `[${prefix}${stepIndex}]`;
  };

  if (hasWatermark) {
    inputArgs.push("-i", watermarkSource);
    const clampedScale = Math.max(0.05, Math.min(0.35, config.watermark.scale || 0.14));
    const clampedOpacity = Math.max(0.1, Math.min(1, config.watermark.opacity || 0.85));
    const targetLogoWidth = Math.max(32, Math.round(width * clampedScale));
    const coords = getWatermarkCoordinates(config.watermark.position, {
      margin: EDGE_MARGIN,
      topOffset: topTickerOffset,
      bottomOffset: bottomTickerOffset,
    });

    chains.push(
      `[1:v]scale=${targetLogoWidth}:-1,format=rgba,colorchannelmixer=aa=${clampedOpacity.toFixed(2)}[wm]`,
    );
    const out = nextLabel("v");
    chains.push(`${currentLabel}[wm]overlay=x=${coords.x}:y=${coords.y}:format=auto${out}`);
    currentLabel = out;
  }

  const vfFilters: string[] = [];

  if (hasLowerThird) {
    const cardW = Math.round(width * 0.36);
    const cardH = subtitle ? 92 : 62;
    const cardX =
      config.lowerThird.position === "bottom-right"
        ? width - cardW - EDGE_MARGIN
        : EDGE_MARGIN;
    const cardY = height - cardH - EDGE_MARGIN - bottomTickerOffset;

    vfFilters.push(
      `drawbox=x=${cardX}:y=${cardY}:w=${cardW}:h=${cardH}:color=0x09090b@0.82:t=fill`,
    );
    vfFilters.push(
      `drawbox=x=${cardX}:y=${cardY}:w=8:h=${cardH}:color=${accentColor}:t=fill`,
    );

    if (headline) {
      vfFilters.push(
        `drawtext=${fontOpt}text='${escapeDrawtext(headline)}':expansion=none:fontcolor=white:fontsize=28:x=${cardX + 24}:y=${cardY + 16}`,
      );
    }
    if (subtitle) {
      vfFilters.push(
        `drawtext=${fontOpt}text='${escapeDrawtext(subtitle)}':expansion=none:fontcolor=0xd4d4d8:fontsize=19:x=${cardX + 24}:y=${cardY + 54}`,
      );
    }
  }

  if (hasNowPlaying) {
    const badgeW = Math.round(width * 0.28);
    const badgeH = 56;
    const pos = config.nowPlaying.position;
    const badgeX =
      pos === "top-right" || pos === "bottom-right"
        ? width - badgeW - EDGE_MARGIN
        : EDGE_MARGIN;
    const badgeY =
      pos === "bottom-left" || pos === "bottom-right"
        ? height - badgeH - EDGE_MARGIN - bottomTickerOffset
        : EDGE_MARGIN + topTickerOffset;

    vfFilters.push(
      `drawbox=x=${badgeX}:y=${badgeY}:w=${badgeW}:h=${badgeH}:color=0x09090b@0.80:t=fill`,
    );
    vfFilters.push(
      `drawbox=x=${badgeX}:y=${badgeY}:w=6:h=${badgeH}:color=${accentBadgeBg}:t=fill`,
    );
    vfFilters.push(
      `drawtext=${fontOpt}text='${escapeDrawtext(nowPlayingPrefix)}':expansion=none:fontcolor=${accentColor}:fontsize=13:x=${badgeX + 18}:y=${badgeY + 9}`,
    );
    vfFilters.push(
      `drawtext=${fontOpt}text='${escapeDrawtext(activeTrackTitle)}':expansion=none:fontcolor=white:fontsize=19:x=${badgeX + 18}:y=${badgeY + 28}`,
    );
  }

  if (hasCountdown) {
    const box = getCountdownBox(
      config.countdown.position,
      width,
      height,
      topTickerOffset,
      bottomTickerOffset,
    );
    const enableExpr = `lte(t\\,${countdownDuration})`;
    const labelText = escapeDrawtext(config.countdown.label || "STARTING IN");
    const timerExpr = `%{eif\\:max(0\\,floor((${countdownDuration}-t)/60))\\:d\\:2}\\:%{eif\\:max(0\\,mod(floor(${countdownDuration}-t)\\,60))\\:d\\:2}`;

    vfFilters.push(
      `drawbox=x=${box.x}:y=${box.y}:w=${box.w}:h=${box.h}:color=0x09090b@0.86:t=fill:enable='${enableExpr}'`,
    );
    vfFilters.push(
      `drawbox=x=${box.x}:y=${box.y}:w=${box.w}:h=4:color=${accentColor}:t=fill:enable='${enableExpr}'`,
    );
    vfFilters.push(
      `drawtext=${fontOpt}text='${labelText}':expansion=none:fontcolor=${accentColor}:fontsize=16:x=${box.x}+(${box.w}-text_w)/2:y=${box.y + 18}:enable='${enableExpr}'`,
    );
    vfFilters.push(
      `drawtext=${fontOpt}text='${timerExpr}':fontcolor=white:fontsize=46:x=${box.x}+(${box.w}-text_w)/2:y=${box.y + 46}:enable='${enableExpr}'`,
    );
  }

  if (hasTicker) {
    const tickerY = config.ticker.position === "top" ? 0 : height - TICKER_HEIGHT;
    const speedPx = TICKER_SPEED_PX_PER_SEC[config.ticker.speed] ?? TICKER_SPEED_PX_PER_SEC.medium;
    const borderY = config.ticker.position === "top" ? TICKER_HEIGHT - 3 : tickerY;

    vfFilters.push(
      `drawbox=x=0:y=${tickerY}:w=${width}:h=${TICKER_HEIGHT}:color=0x09090b@0.88:t=fill`,
    );
    vfFilters.push(
      `drawbox=x=0:y=${borderY}:w=${width}:h=3:color=${accentColor}:t=fill`,
    );
    vfFilters.push(
      `drawtext=${fontOpt}text='${escapeDrawtext(tickerText)}':expansion=none:fontcolor=white:fontsize=22:x=w-mod(t*${speedPx}\\,w+tw):y=${tickerY + 13}`,
    );
  }

  if (vfFilters.length > 0) {
    chains.push(`${currentLabel}${vfFilters.join(",")}[vout]`);
    currentLabel = "[vout]";
  } else {
    const lastIdx = chains.length - 1;
    chains[lastIdx] = chains[lastIdx]!.replace(/\[v\d+\]$/, "[vout]");
    currentLabel = "[vout]";
  }

  const filterComplex = chains.join(";");
  const filterArgs = ["-filter_complex", filterComplex, "-map", currentLabel, "-map", "0:a?"];

  return {
    enabled: true,
    filterComplex,
    inputArgs,
    filterArgs,
    videoCodecArgs: ["-c:v", "libx264", "-preset", "superfast", "-pix_fmt", "yuv420p", "-g", "60"],
    ffmpegArgs: [...inputArgs, ...filterArgs],
    videoOutputLabel: currentLabel,
    requiresReencode: true,
  };
}
