import { db } from "@liveit/db";
import { Router, type Request, type Router as ExpressRouter } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { rm } from "node:fs/promises";
import { downloadPlaylist } from "./media.js";

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
const STREAM_KEY_PATTERN = /^[A-Za-z0-9_~.:/?=&-]{1,300}$/;
const TEE_UNSAFE_PATTERN = /[\s|\[\]\\'"\u0000-\u001f\u007f]/;
const MAX_DESTINATIONS = 16;

export interface MultistreamDestination {
  id: string;
  label: string;
  rtmpUrl: string;
  streamKey: string;
}

interface RunningMultistream {
  videoId: string;
  userId: string;
  destinationIds: string[];
  abort: AbortController;
  child?: ChildProcess;
  file?: string;
  done?: Promise<void>;
}

const running = new Map<string, RunningMultistream>();

function validId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function ownedObject(key: string, userId: string): boolean {
  return key.startsWith(`uploads/${userId}/sg-`);
}

function authorized(req: Request): boolean {
  const token = process.env.WORKER_TOKEN;
  if (!token) return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const presented = Buffer.from(req.headers.authorization || "");
  return expected.length === presented.length && timingSafeEqual(expected, presented);
}

function isValidRtmpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 500) return false;
  if (TEE_UNSAFE_PATTERN.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "rtmp:" && parsed.protocol !== "rtmps:") return false;
    if (!parsed.hostname) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isValidStreamKey(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 300) return false;
  if (TEE_UNSAFE_PATTERN.test(value)) return false;
  return STREAM_KEY_PATTERN.test(value);
}

function parseDestinations(raw: unknown): MultistreamDestination[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_DESTINATIONS) return null;
  const result: MultistreamDestination[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const { id, label, rtmpUrl, streamKey } = item as Record<string, unknown>;
    if (!validId(id)) return null;
    if (typeof label !== "string" || !label.trim() || label.length > 100) return null;
    if (!isValidRtmpUrl(rtmpUrl)) return null;
    if (!isValidStreamKey(streamKey)) return null;
    result.push({
      id,
      label: label.trim(),
      rtmpUrl: rtmpUrl.trim(),
      streamKey: streamKey.trim(),
    });
  }
  return result;
}

function buildTeeTarget(destinations: MultistreamDestination[]): string {
  return destinations
    .map((dest) => {
      const base = dest.rtmpUrl.replace(/\/+$/, "");
      const key = dest.streamKey.replace(/^\/+/, "");
      return `[f=flv:onfail=ignore]${base}/${key}`;
    })
    .join("|");
}

function startMultistreamFfmpeg(file: string, destinations: MultistreamDestination[]): ChildProcess {
  const teeTarget = buildTeeTarget(destinations);
  // Keep FFmpeg output silenced: tee targets contain secret stream keys.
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
      "-map",
      "0:v",
      "-map",
      "0:a?",
      "-c",
      "copy",
      "-f",
      "tee",
      teeTarget,
    ],
    { stdio: ["ignore", "ignore", "ignore"] },
  );
}

async function runMultistream(
  entry: RunningMultistream,
  s3Key: string,
  destinations: MultistreamDestination[],
): Promise<void> {
  const { videoId, userId, abort } = entry;
  let timeout: NodeJS.Timeout | undefined;
  try {
    timeout = setTimeout(() => abort.abort(), 20 * 60 * 1000);
    const [downloaded] = await downloadPlaylist([s3Key], abort.signal);
    clearTimeout(timeout);
    timeout = undefined;
    if (!downloaded) throw new Error("Failed to download media");
    entry.file = downloaded;
    if (abort.signal.aborted) return;

    const child = startMultistreamFfmpeg(downloaded, destinations);
    entry.child = child;

    const exited = new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", () => resolve());
    });
    void exited.catch(() => {});

    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });

    if (abort.signal.aborted) {
      child.kill("SIGKILL");
      await exited.catch(() => {});
      return;
    }

    const now = new Date();
    await Promise.all([
      db.video.updateMany({
        where: { id: videoId, userId },
        data: { status: "streaming", live_startedAt: now, live_stoppedAt: null },
      }),
      db.streamDestination.updateMany({
        where: { id: { in: entry.destinationIds }, userId },
        data: { lastConnectedAt: now },
      }),
    ]);

    await exited;
    if (!abort.signal.aborted) {
      await db.video.updateMany({
        where: { id: videoId, userId },
        data: { status: "failed", live_stoppedAt: new Date() },
      });
    }
  } catch {
    if (entry.child && !entry.child.killed) entry.child.kill("SIGKILL");
    if (!abort.signal.aborted) {
      await db.video
        .updateMany({
          where: { id: videoId, userId },
          data: { status: "failed", live_stoppedAt: new Date() },
        })
        .catch(() => {});
    }
  } finally {
    if (timeout) clearTimeout(timeout);
    if (entry.file) {
      await rm(entry.file, { force: true }).catch(() => {});
    }
    if (running.get(videoId) === entry) {
      running.delete(videoId);
    }
  }
}

export function hasMultistreamJob(videoId: string): boolean {
  return running.has(videoId);
}

export async function stopMultistreamJob(videoId: string): Promise<void> {
  const entry = running.get(videoId);
  if (!entry) return;
  entry.abort.abort();
  entry.child?.kill("SIGKILL");
  await entry.done;
}

async function stopAllMultistreams(): Promise<void> {
  await Promise.all([...running.keys()].map(stopMultistreamJob));
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    void stopAllMultistreams().finally(() => process.exit(0));
  });
}

process.once("exit", () => {
  for (const entry of running.values()) {
    entry.child?.kill("SIGKILL");
  }
});

export const multistreamRouter: ExpressRouter = Router();

multistreamRouter.use("/multistream", (req, res, next) => {
  if (!authorized(req)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
});

multistreamRouter.post("/multistream/start", async (req, res) => {
  try {
    const { videoId, userId, destinations: rawDestinations } = req.body || {};
    if (!validId(videoId) || !validId(userId)) {
      res.status(400).json({ error: "Invalid videoId or userId" });
      return;
    }
    const destinations = parseDestinations(rawDestinations);
    if (!destinations) {
      res.status(400).json({ error: "Provide 1 to 16 valid RTMP/RTMPS destinations" });
      return;
    }

    const video = await db.video.findFirst({
      where: { id: videoId, userId },
      select: { id: true, userId: true, s3Key: true },
    });
    if (!video || video.userId !== userId || !video.s3Key || !ownedObject(video.s3Key, userId)) {
      res.status(404).json({ error: "Video not found" });
      return;
    }

    if (running.has(videoId) || [...running.values()].some((r) => r.userId === userId)) {
      res.status(409).json({ error: "A multistream is already active" });
      return;
    }

    const entry: RunningMultistream = {
      videoId,
      userId,
      destinationIds: destinations.map((d) => d.id),
      abort: new AbortController(),
    };
    running.set(videoId, entry);
    entry.done = runMultistream(entry, video.s3Key, destinations);

    res.status(202).json({
      status: "processing_started",
      videoId,
      destinationCount: destinations.length,
    });
  } catch {
    res.status(500).json({ error: "Failed to start multistream" });
  }
});

multistreamRouter.post("/multistream/stop", async (req, res) => {
  try {
    const { videoId, userId } = req.body || {};
    if (!validId(videoId) || !validId(userId)) {
      res.status(400).json({ error: "Invalid videoId or userId" });
      return;
    }

    const video = await db.video.findFirst({
      where: { id: videoId, userId },
      select: { id: true, userId: true },
    });
    if (!video || video.userId !== userId) {
      res.status(404).json({ error: "Video not found" });
      return;
    }

    await stopMultistreamJob(videoId);
    await db.video.updateMany({
      where: { id: videoId, userId },
      data: { status: "stopped", live_stoppedAt: new Date() },
    });

    res.json({ status: "multistream stopped", videoId });
  } catch {
    res.status(500).json({ error: "Failed to stop multistream" });
  }
});
