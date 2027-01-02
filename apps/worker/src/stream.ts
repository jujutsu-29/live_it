import { spawn, type ChildProcess } from "node:child_process";
import {
  buildWorkerOverlayFilters,
  type WorkerOverlayConfig,
} from "./overlays/ffmpeg-filters.js";

export interface StartStreamingOptions {
  overlayConfig?: WorkerOverlayConfig;
  watermarkPath?: string;
  currentTrackTitle?: string;
}

const DEFAULT_VIDEO_ENCODING_ARGS = [
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-tune",
  "zerolatency",
  "-pix_fmt",
  "yuv420p",
  "-r",
  "30",
  "-g",
  "60",
  "-keyint_min",
  "60",
  "-sc_threshold",
  "0",
  "-b:v",
  "2500k",
  "-maxrate",
  "3000k",
  "-bufsize",
  "6000k",
] as const;

const REQUIRED_OVERLAY_VIDEO_FLAGS: ReadonlyArray<readonly [flag: string, value: string]> = [
  ["-pix_fmt", "yuv420p"],
  ["-g", "60"],
  ["-keyint_min", "60"],
  ["-sc_threshold", "0"],
];

export function buildStreamFfmpegArgs(
  streamKey: string,
  file: string,
  options?: StartStreamingOptions,
): string[] {
  const filters = options?.overlayConfig
    ? buildWorkerOverlayFilters(options.overlayConfig, {
        watermarkPath: options.watermarkPath,
        currentTrackTitle: options.currentTrackTitle,
      })
    : null;

  const args = [
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-re",
    "-stream_loop",
    "-1",
    "-i",
    file,
  ];

  if (filters?.enabled) {
    args.push(...filters.inputArgs, ...filters.filterArgs, ...filters.videoCodecArgs);
    for (const [flag, value] of REQUIRED_OVERLAY_VIDEO_FLAGS) {
      if (!filters.videoCodecArgs.includes(flag)) {
        args.push(flag, value);
      }
    }
  } else {
    args.push(...DEFAULT_VIDEO_ENCODING_ARGS);
  }

  args.push(
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-flvflags",
    "no_duration_filesize",
    "-f",
    "flv",
    `rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`,
  );

  return args;
}

export function startStreaming(
  streamKey: string,
  file: string,
  options?: StartStreamingOptions,
): ChildProcess {
  const args = buildStreamFfmpegArgs(streamKey, file, options);

  // Keep FFmpeg diagnostic output private: an ingest URL can include the secret stream key.
  return spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "ignore"] });
}
