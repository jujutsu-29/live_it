import { escapeDrawtext } from "../overlays/ffmpeg-filters.js";

export interface VerticalCaptionCue {
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
}

export interface VerticalClipCommandOptions {
  inputPath: string;
  outputPath: string;
  startSec: number;
  endSec: number;
  width?: number;
  height?: number;
  burnCaptions?: boolean;
  captions?: VerticalCaptionCue[];
  subtitleFilePath?: string;
  fontFile?: string;
}

export interface VerticalClipCommandResult {
  width: number;
  height: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  filterComplex: string;
  inputArgs: string[];
  filterArgs: string[];
  videoCodecArgs: string[];
  audioCodecArgs: string[];
  outputArgs: string[];
  ffmpegArgs: string[];
}

const DEFAULT_WIDTH = 1080;
const DEFAULT_HEIGHT = 1920;
const DEFAULT_FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";

function escapeSubtitlePath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "'\\''")
    .replace(/,/g, "\\,")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

/**
 * Builds deterministic FFmpeg arguments for exporting a `9:16` vertical (1080x1920)
 * highlight clip with center crop and optional burned-in captions.
 * Reuses `escapeDrawtext` from the worker overlay filtergraph helper.
 */
export function buildVerticalClipCommand(
  options: VerticalClipCommandOptions,
): VerticalClipCommandResult {
  const width = Math.max(360, Math.round(options.width ?? DEFAULT_WIDTH));
  const height = Math.max(640, Math.round(options.height ?? DEFAULT_HEIGHT));
  const startSec = Math.max(0, Number(options.startSec.toFixed(3)));
  const rawDuration = Math.max(1, options.endSec - startSec);
  const durationSec = Number(Math.min(60, rawDuration).toFixed(3));
  const endSec = Number((startSec + durationSec).toFixed(3));

  const filters: string[] = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    "setsar=1",
  ];

  const burnCaptions = options.burnCaptions ?? true;
  if (burnCaptions) {
    if (options.subtitleFilePath?.trim()) {
      const escapedPath = escapeSubtitlePath(options.subtitleFilePath.trim());
      filters.push(
        `subtitles='${escapedPath}':force_style='Fontsize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H80000000,BorderStyle=3,MarginV=90,Alignment=2'`,
      );
    } else if (options.captions && options.captions.length > 0) {
      const fontPath = (options.fontFile ?? DEFAULT_FONT).trim();
      const fontOpt = fontPath ? `fontfile='${escapeDrawtext(fontPath)}':` : "";
      const fontSize = Math.max(24, Math.round(width * 0.044));
      const captionY = Math.round(height * 0.78);

      for (const cue of options.captions) {
        const cueStart = Math.max(0, Math.min(durationSec, Number(cue.startSec) || 0));
        const cueEnd = Math.max(cueStart + 0.1, Math.min(durationSec, Number(cue.endSec) || cueStart + 2));
        const rawText = cue.text.trim();
        if (!rawText || cueEnd <= cueStart) continue;

        const clipped = rawText.length > 64 ? `${rawText.slice(0, 61).trimEnd()}...` : rawText;
        const escaped = escapeDrawtext(clipped);
        const enableExpr = `between(t\\,${cueStart.toFixed(2)}\\,${cueEnd.toFixed(2)})`;

        filters.push(
          `drawtext=${fontOpt}text='${escaped}':expansion=none:fontcolor=white:fontsize=${fontSize}:box=1:boxcolor=0x09090b@0.72:boxborderw=14:x=(w-text_w)/2:y=${captionY}:enable='${enableExpr}'`,
        );
      }
    }
  }

  const filterComplex = `[0:v]${filters.join(",")}[vout]`;
  const inputArgs = [
    "-y",
    "-ss",
    startSec.toFixed(3),
    "-i",
    options.inputPath,
    "-t",
    durationSec.toFixed(3),
  ];
  const filterArgs = ["-filter_complex", filterComplex, "-map", "[vout]", "-map", "0:a?"];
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
  ];
  const audioCodecArgs = ["-c:a", "aac", "-b:a", "128k", "-ar", "48000"];
  const outputArgs = ["-movflags", "+faststart", options.outputPath];

  return {
    width,
    height,
    startSec,
    endSec,
    durationSec,
    filterComplex,
    inputArgs,
    filterArgs,
    videoCodecArgs,
    audioCodecArgs,
    outputArgs,
    ffmpegArgs: [...inputArgs, ...filterArgs, ...videoCodecArgs, ...audioCodecArgs, ...outputArgs],
  };
}
