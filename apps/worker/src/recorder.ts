import express, { Router, type NextFunction, type Request, type Response } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, mkdirSync } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { db } from "@liveit/db";

interface ActiveRecording {
  userId: string;
  videoId: string;
  title: string;
  tempFile: string;
  startedAt: Date;
  proc: ChildProcess;
  exited: Promise<void>;
  stopping: boolean;
}

const activeRecordings = new Map<string, ActiveRecording>();
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;
const TEMP_DIR = join(tmpdir(), "liveit-recordings");

const s3 = new S3Client({ region: process.env.AWS_REGION });

function isValidId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function sanitizeTitle(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim().slice(0, 160);
  }
  return fallback.slice(0, 160);
}

function isOwnedSourceKey(key: string, userId: string): boolean {
  return (
    key.startsWith(`uploads/${userId}/`) ||
    key.startsWith(`recordings/${userId}/`)
  );
}

function verifyWorkerToken(req: Request, res: Response, next: NextFunction): void {
  const token = process.env.WORKER_TOKEN || "";
  const expected = Buffer.from("Bearer " + token);
  const presented = Buffer.from(req.headers.authorization || "");
  if (
    !token ||
    expected.length !== presented.length ||
    !timingSafeEqual(expected, presented)
  ) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

async function stopFfmpegCleanly(proc: ChildProcess, exited: Promise<void>): Promise<void> {
  if (proc.exitCode !== null || proc.killed) {
    await exited;
    return;
  }

  let finished = false;
  const done = exited.finally(() => {
    finished = true;
  });

  try {
    if (proc.stdin && !proc.stdin.destroyed && proc.stdin.writable) {
      proc.stdin.write("q\n");
      proc.stdin.end();
    } else {
      proc.kill("SIGINT");
    }
  } catch {
    try {
      proc.kill("SIGINT");
    } catch {
      // Process may already have exited.
    }
  }

  const sigintTimer = setTimeout(() => {
    if (!finished && proc.exitCode === null) {
      try {
        proc.kill("SIGINT");
      } catch {
        // Ignore if already terminated.
      }
    }
  }, 300);

  const sigkillTimer = setTimeout(() => {
    if (!finished && proc.exitCode === null) {
      try {
        proc.kill("SIGKILL");
      } catch {
        // Ignore if already terminated.
      }
    }
  }, 10_000);

  try {
    await done;
  } finally {
    clearTimeout(sigintTimer);
    clearTimeout(sigkillTimer);
  }
}

function statusPayload(userId: string) {
  const active = activeRecordings.get(userId);
  if (!active) {
    return {
      isRecording: false,
      startedAt: null as string | null,
      videoId: null as string | null,
      title: null as string | null,
    };
  }
  return {
    isRecording: true,
    startedAt: active.startedAt.toISOString(),
    videoId: active.videoId,
    title: active.title,
  };
}

export const recorderRouter: Router = Router();
recorderRouter.use(express.json({ limit: "16kb" }));
recorderRouter.use(verifyWorkerToken);

recorderRouter.post("/recordings/start", async (req, res) => {
  try {
    const { videoId, userId, title } = req.body || {};
    if (!isValidId(videoId) || !isValidId(userId)) {
      res.status(400).json({ error: "Invalid videoId or userId" });
      return;
    }

    if (activeRecordings.has(userId)) {
      res.status(409).json({ error: "A recording is already active for this account" });
      return;
    }

    const bucket = process.env.AWS_S3_BUCKET;
    if (!bucket) {
      res.status(503).json({ error: "Storage bucket is not configured" });
      return;
    }

    const video = await db.video.findFirst({
      where: { id: videoId, userId },
      select: { id: true, userId: true, title: true, s3Key: true },
    });

    if (
      !video ||
      video.userId !== userId ||
      !video.s3Key ||
      !isOwnedSourceKey(video.s3Key, userId)
    ) {
      res.status(404).json({ error: "Source video not found" });
      return;
    }

    const sourceUrl = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: bucket, Key: video.s3Key }),
      { expiresIn: 3600 },
    );

    mkdirSync(TEMP_DIR, { recursive: true, mode: 0o700 });
    const tempFile = join(TEMP_DIR, `${randomUUID()}.mp4`);
    const recordingTitle = sanitizeTitle(title, `${video.title} (Recording)`);

    const proc = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-re",
        "-stream_loop",
        "-1",
        "-i",
        sourceUrl,
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        "-y",
        tempFile,
      ],
      { stdio: ["pipe", "ignore", "ignore"] },
    );

    const exited = new Promise<void>((resolve) => {
      proc.once("close", () => resolve());
      proc.once("error", () => resolve());
    });

    await new Promise<void>((resolve, reject) => {
      proc.once("spawn", resolve);
      proc.once("error", reject);
    });

    const recording: ActiveRecording = {
      userId,
      videoId: video.id,
      title: recordingTitle,
      tempFile,
      startedAt: new Date(),
      proc,
      exited,
      stopping: false,
    };

    activeRecordings.set(userId, recording);

    void exited.then(async () => {
      if (!recording.stopping) {
        if (activeRecordings.get(userId) === recording) {
          activeRecordings.delete(userId);
        }
        await rm(recording.tempFile, { force: true }).catch(() => {});
      }
    });

    res.status(202).json(statusPayload(userId));
  } catch {
    res.status(500).json({ error: "Failed to start recording" });
  }
});

recorderRouter.post("/recordings/stop", async (req, res) => {
  const { userId, title } = req.body || {};
  if (!isValidId(userId)) {
    res.status(400).json({ error: "Invalid userId" });
    return;
  }

  const recording = activeRecordings.get(userId);
  if (!recording) {
    res.status(404).json({ error: "No active recording found" });
    return;
  }
  if (recording.stopping) {
    res.status(409).json({ error: "Recording is already stopping" });
    return;
  }

  const bucket = process.env.AWS_S3_BUCKET;
  if (!bucket) {
    res.status(503).json({ error: "Storage bucket is not configured" });
    return;
  }

  recording.stopping = true;

  try {
    await stopFfmpegCleanly(recording.proc, recording.exited);

    const fileStat = await stat(recording.tempFile).catch(() => null);
    if (!fileStat || fileStat.size <= 0) {
      res.status(422).json({ error: "Recorded file was empty or unavailable" });
      return;
    }

    const s3Key = `recordings/${userId}/${randomUUID()}.mp4`;
    const bodyStream = createReadStream(recording.tempFile);

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: s3Key,
        Body: bodyStream,
        ContentType: "video/mp4",
        ContentLength: fileStat.size,
      }),
    );

    const durationSec = Math.max(
      1,
      Math.round((Date.now() - recording.startedAt.getTime()) / 1000),
    );
    const finalTitle = sanitizeTitle(title, recording.title);

    const savedVideo = await db.video.create({
      data: {
        userId,
        title: finalTitle,
        s3Key,
        status: "active",
        duration: durationSec,
        size: String(fileStat.size),
        description: `Broadcast recording captured on ${recording.startedAt.toISOString()}`,
      },
    });

    res.json({ recording: savedVideo });
  } catch {
    res.status(500).json({ error: "Failed to finalize and save recording" });
  } finally {
    if (activeRecordings.get(userId) === recording) {
      activeRecordings.delete(userId);
    }
    await rm(recording.tempFile, { force: true }).catch(() => {});
  }
});

const statusHandler = (req: Request, res: Response): void => {
  const userId = req.body?.userId ?? req.query?.userId;
  if (!isValidId(userId)) {
    res.status(400).json({ error: "Invalid userId" });
    return;
  }
  res.json(statusPayload(userId));
};

recorderRouter.post("/recordings/status", statusHandler);
recorderRouter.get("/recordings/status", statusHandler);
