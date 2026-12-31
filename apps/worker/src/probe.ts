import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import express from "express";
import { db } from "@liveit/db";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export interface ProbeReport {
  durationSec: number;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  bitrateKbps: number | null;
  streamReady: boolean;
  issues: string[];
}

function parseFps(rate?: string): number | null {
  if (!rate) return null;
  const [n, d] = rate.split("/").map(Number);
  if (!n || !Number.isFinite(n)) return null;
  const v = d ? n / d : n;
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

function runFfprobe(input: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffprobe", ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", input], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 30000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (c) => {
      out += c;
      if (out.length > 4_000_000) child.kill("SIGKILL");
    });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error("ffprobe failed"));
      try { resolve(JSON.parse(out)); } catch { reject(new Error("ffprobe output invalid")); }
    });
  });
}

export async function probeVideoFile(filePath: string): Promise<ProbeReport> {
  const data = await runFfprobe(filePath);
  const streams: any[] = data.streams || [];
  const v = streams.find((s) => s.codec_type === "video");
  const a = streams.find((s) => s.codec_type === "audio");
  const fmt = data.format || {};
  const durationSec = Math.round(Number(fmt.duration || v?.duration || 0));
  const sizeBytes = Number(fmt.size || 0);
  const bitrate = Number(fmt.bit_rate || v?.bit_rate || 0);
  const bitrateKbps = bitrate ? Math.round(bitrate / 1000) : null;
  const fps = parseFps(v?.avg_frame_rate) ?? parseFps(v?.r_frame_rate);
  const videoCodec: string | null = v?.codec_name ?? null;
  const audioCodec: string | null = a?.codec_name ?? null;

  const issues: string[] = [];
  if (!v) issues.push("No video stream found");
  else if (videoCodec !== "h264") issues.push(`Video codec is ${videoCodec}; YouTube RTMP expects H.264`);
  if (!a) issues.push("No audio stream found");
  else if (audioCodec !== "aac") issues.push(`Audio codec is ${audioCodec}; YouTube RTMP expects AAC`);
  if (fps !== null && fps > 60) issues.push(`Frame rate ${fps} fps exceeds 60 fps`);
  if (fps !== null && fps < 15) issues.push(`Frame rate ${fps} fps is unusually low`);
  if (bitrateKbps !== null && bitrateKbps > 51000) issues.push(`Bitrate ${bitrateKbps} kbps is above 51000 kbps`);
  if (bitrateKbps !== null && bitrateKbps < 300) issues.push(`Bitrate ${bitrateKbps} kbps is very low`);
  if (durationSec <= 0) issues.push("Duration could not be determined");

  return {
    durationSec,
    sizeBytes,
    width: v?.width ?? null,
    height: v?.height ?? null,
    fps,
    videoCodec,
    audioCodec,
    bitrateKbps,
    streamReady: issues.length === 0,
    issues,
  };
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + " GB";
  return (bytes / 1024 ** 2).toFixed(1) + " MB";
}

const valid = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);

export const probeRouter: express.Router = express.Router();
const s3 = new S3Client({ region: process.env.AWS_REGION });

probeRouter.post("/probe-video", express.json({ limit: "16kb" }), async (req, res) => {
  const expected = Buffer.from("Bearer " + (process.env.WORKER_TOKEN || ""));
  const presented = Buffer.from(req.headers.authorization || "");
  if (!process.env.WORKER_TOKEN || expected.length !== presented.length || !timingSafeEqual(expected, presented)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const { id, userId } = req.body || {};
    if (!valid(id) || !valid(userId)) { res.status(400).json({ error: "Invalid request" }); return; }
    const video = await db.video.findFirst({ where: { id, userId } });
    if (!video || video.userId !== userId || !video.s3Key || !video.s3Key.startsWith("uploads/" + userId + "/sg-")) {
      res.status(404).json({ error: "Video not found" });
      return;
    }
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: process.env.AWS_S3_BUCKET!, Key: video.s3Key }),
      { expiresIn: 300 },
    );
    const report = await probeVideoFile(url);
    await db.video.updateMany({
      where: { id: video.id, userId },
      data: {
        ...(report.durationSec > 0 ? { duration: report.durationSec } : {}),
        ...(report.sizeBytes > 0 ? { size: formatSize(report.sizeBytes) } : {}),
      },
    });
    res.json(report);
  } catch {
    res.status(500).json({ error: "Failed to probe video" });
  }
});
