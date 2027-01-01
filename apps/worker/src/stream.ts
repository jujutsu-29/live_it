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

export function startStreaming(
  streamKey: string,
  file: string,
  options?: StartStreamingOptions,
): ChildProcess {
  const filters = options?.overlayConfig
    ? buildWorkerOverlayFilters(options.overlayConfig, {
        watermarkPath: options.watermarkPath,
        currentTrackTitle: options.currentTrackTitle,
      })
    : null;

  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-re", "-stream_loop", "-1", "-i", file];

  if (filters?.enabled) {
    args.push(...filters.inputArgs, ...filters.filterArgs, ...filters.videoCodecArgs);
  } else {
    args.push("-c:v", "copy");
  }

  args.push(
    "-c:a",
    "copy",
    "-f",
    "flv",
    `rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`,
  );

  // Keep FFmpeg diagnostic output private: an ingest URL can include the secret stream key.
  return spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "ignore"] });
}
