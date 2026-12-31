import { spawn, type ChildProcess } from "node:child_process";
export { downloadVideo } from "./media.js";
export function startStreaming(streamKey: string, file: string): ChildProcess {
  // Keep FFmpeg diagnostic output private: an ingest URL can include the secret stream key.
  return spawn(
    "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-re",
      "-stream_loop",
      "-1",
      "-i",
      file,
      "-c:v",
      "copy",
      "-c:a",
      "copy",
      "-f",
      "flv",
      `rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`,
    ],
    { stdio: ["ignore", "ignore", "ignore"] },
  );
}
