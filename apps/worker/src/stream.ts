import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { db } from "@liveit/db";
import {
  StreamWatchdog,
  cleanupFileSafe,
  cleanupOrphanedDownloads,
} from "./watchdog.js";

const s3 = new S3Client({
  region: process.env.AWS_REGION || "us-east-1",
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? {
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
      }
    : {}),
});

interface ActiveStreamEntry {
  watchdog: StreamWatchdog;
  filePath: string;
  jobId?: number;
}

const activeStreams = new Map<string, ActiveStreamEntry>();

const homeDir = os.homedir() || "/root";
export const defaultDownloadDir = path.join(homeDir, "video_downloads");

export function getActiveStreamCount(): number {
  return activeStreams.size;
}

export function isStreamActive(id: string): boolean {
  return activeStreams.has(id);
}

export function cleanupStartupDownloads(outputDir = defaultDownloadDir): number {
  const activeFiles = new Set(
    Array.from(activeStreams.values()).map((entry) => entry.filePath)
  );
  return cleanupOrphanedDownloads(outputDir, activeFiles);
}

export async function downloadVideo(
  s3Key: string,
  outputDir = defaultDownloadDir
): Promise<string> {
  if (!s3Key) throw new Error("s3Key is required");

  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_REGION;

  if (!bucket || !region) {
    throw new Error("AWS_S3_BUCKET or AWS_REGION environment variable is not set.");
  }

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const safeBaseName = path.basename(s3Key);
  const outputPath = path.join(outputDir, `${Date.now()}-${safeBaseName}`);

  if (fs.existsSync(outputPath)) {
    cleanupFileSafe(outputPath);
  }

  const command = new GetObjectCommand({ Bucket: bucket, Key: s3Key });
  const s3Url = await getSignedUrl(s3, command, { expiresIn: 3600 });

  console.log(`⬇️ Downloading S3 object ${s3Key}...`);

  const response = await fetch(s3Url);
  if (!response.ok) {
    throw new Error(
      `Failed to download video: ${response.status} ${response.statusText}`
    );
  }
  if (!response.body) {
    throw new Error("Response body is null, cannot download.");
  }

  const fileStream = fs.createWriteStream(outputPath);

  try {
    // Convert Web ReadableStream from global fetch to Node.js Readable
    const nodeReadable = Readable.fromWeb(
      response.body as unknown as import("stream/web").ReadableStream
    );
    await pipeline(nodeReadable, fileStream);
    console.log(`✅ Downloaded video to ${outputPath}`);
    return outputPath;
  } catch (streamError) {
    console.error("❌ Error during file stream write:", streamError);
    cleanupFileSafe(outputPath);
    throw new Error(`Failed to write video to disk: ${streamError}`);
  }
}

export interface StartStreamingOptions {
  jobId?: number;
}

export function startStreaming(
  id: string,
  streamKey: string,
  inputFile: string,
  options: StartStreamingOptions = {}
): StreamWatchdog {
  const { jobId } = options;
  console.log(`🎥 Starting FFmpeg stream for video ${id} from ${inputFile}...`);

  const watchdog = new StreamWatchdog({
    id,
    inputFile,
    earlyFailureMs: 10_000,
    healthyThresholdMs: 15_000,
    maxRetries: 3,
    baseBackoffMs: 2_000,
    spawnProcess: () =>
      spawn("ffmpeg", [
        "-re",
        "-stream_loop",
        "-1",
        "-i",
        inputFile,
        "-c:v",
        "copy",
        "-c:a",
        "copy",
        "-f",
        "flv",
        `rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`,
      ], { stdio: "ignore" }),
    onFailed: async (reason) => {
      activeStreams.delete(id);
      console.error(`❌ Stream ${id} failed: ${reason}`);
      try {
        await db.video.updateMany({
          where: { id },
          data: { status: "failed", live_stoppedAt: new Date() },
        });
        if (jobId !== undefined) {
          await db.videoJob.updateMany({
            where: { id: jobId },
            data: { status: "failed" },
          });
        } else {
          await db.videoJob.updateMany({
            where: { videoId: id, status: "processing" },
            data: { status: "failed" },
          });
        }
      } catch (dbErr) {
        console.error(`Failed to mark video/job failed for ${id}:`, dbErr);
      }
    },
    onStopped: async () => {
      activeStreams.delete(id);
      console.log(`🛑 Stream ${id} stopped cleanly.`);
      try {
        await db.video.updateMany({
          where: { id },
          data: { status: "stopped", live_stoppedAt: new Date() },
        });
        if (jobId !== undefined) {
          await db.videoJob.updateMany({
            where: { id: jobId },
            data: { status: "done" },
          });
        } else {
          await db.videoJob.updateMany({
            where: { videoId: id, status: { in: ["pending", "processing"] } },
            data: { status: "done" },
          });
        }
      } catch (dbErr) {
        console.error(`Failed to mark video/job stopped for ${id}:`, dbErr);
      }
    },
  });

  activeStreams.set(id, { watchdog, filePath: inputFile, jobId });
  watchdog.start();
  return watchdog;
}

export async function killStreaming(id: string): Promise<void> {
  const entry = activeStreams.get(id);
  if (entry) {
    await entry.watchdog.stop();
    activeStreams.delete(id);
    return;
  }

  console.log(`Stream ${id} not active in memory; ensuring DB status is stopped.`);
  try {
    await db.video.updateMany({
      where: { id },
      data: { status: "stopped", live_stoppedAt: new Date() },
    });
    await db.videoJob.updateMany({
      where: { videoId: id, status: { in: ["pending", "processing"] } },
      data: { status: "done" },
    });
  } catch (err) {
    console.error(`Failed to update DB while stopping inactive stream ${id}:`, err);
  }
}

export async function stopAllStreams(): Promise<void> {
  const entries = Array.from(activeStreams.entries());
  if (entries.length === 0) return;

  console.log(`🛑 Stopping ${entries.length} active stream(s) for shutdown...`);
  await Promise.allSettled(
    entries.map(async ([id, entry]) => {
      try {
        await entry.watchdog.stop();
      } catch (err) {
        console.error(`Error stopping stream ${id} during shutdown:`, err);
      }
    })
  );
  activeStreams.clear();
}
