import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import { db } from "@liveit/db";
import { deleteVideoFromS3 } from "./processingJob.js";
import {
  cleanupStartupDownloads,
  getActiveStreamCount,
  killStreaming,
  stopAllStreams,
} from "./stream.js";
import { addStreamJob, reconcileOrphanedStreams } from "./queue.js";
import { startScheduler, stopScheduler } from "./scheduler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const app = express();
app.use(express.json());

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST"],
    credentials: true,
  })
);

let warnedMissingToken = false;

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireWorkerAuth(req: Request, res: Response, next: NextFunction) {
  const expectedToken = process.env.WORKER_TOKEN;

  if (!expectedToken) {
    if (process.env.NODE_ENV === "production") {
      console.error("🔒 WORKER_TOKEN is not configured in production; rejecting request.");
      return res.status(503).json({ error: "Worker authentication is not configured" });
    }
    if (!warnedMissingToken) {
      warnedMissingToken = true;
      console.warn("⚠️ WORKER_TOKEN is not set (non-production mode); allowing unauthenticated worker requests.");
    }
    return next();
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized: missing Bearer token" });
  }

  const providedToken = authHeader.slice("Bearer ".length).trim();
  if (!providedToken || !timingSafeEquals(providedToken, expectedToken)) {
    return res.status(401).json({ error: "Unauthorized: invalid Bearer token" });
  }

  return next();
}

app.get("/", (_req, res) => {
  res.send("Worker is running");
});

app.get("/health", (_req, res) => {
  const memoryMb = Math.round((process.memoryUsage().rss / 1024 / 1024) * 100) / 100;
  res.status(200).json({
    ok: true,
    activeStreams: getActiveStreamCount(),
    uptimeSec: Math.floor(process.uptime()),
    memoryMb,
  });
});

app.post("/delete-video", requireWorkerAuth, async (req, res) => {
  const { id, userId } = req.body ?? {};
  if (!id || typeof id !== "string") {
    return res.status(400).json({ error: "Video ID is required" });
  }
  if (!userId || typeof userId !== "string") {
    return res.status(400).json({ error: "userId is required" });
  }

  try {
    const video = await db.video.findUnique({ where: { id } });
    if (!video) {
      return res.status(404).json({ error: "Video not found" });
    }
    if (video.userId !== userId) {
      return res.status(403).json({ error: "Forbidden: video does not belong to user" });
    }

    // Ensure any active stream for this video is stopped before deleting
    await killStreaming(id);

    if (video.s3Key) {
      console.log(`Deleting video ${id} from S3 with key: ${video.s3Key}`);
      await deleteVideoFromS3(video.s3Key);
    }

    await db.video.delete({ where: { id } });
    console.log(`Deleted video ${id} from DB`);
    return res.status(200).json({ message: "Video deleted successfully" });
  } catch (error) {
    console.error("Error deleting video:", error);
    return res.status(500).json({ error: "Error deleting video" });
  }
});

app.post("/start-stream", requireWorkerAuth, async (req, res) => {
  try {
    const { id, userId, streamKey } = req.body ?? {};
    if (!id || typeof id !== "string" || !streamKey || typeof streamKey !== "string") {
      return res.status(400).json({ error: "Missing id or streamKey" });
    }
    if (!userId || typeof userId !== "string") {
      return res.status(400).json({ error: "Missing userId" });
    }

    const video = await db.video.findUnique({ where: { id } });
    if (!video) {
      return res.status(404).json({ error: "Video not found" });
    }
    if (video.userId !== userId) {
      return res.status(403).json({ error: "Forbidden: video does not belong to user" });
    }
    if (!video.s3Key) {
      return res.status(404).json({ error: "Video S3 key missing" });
    }

    const { jobId, alreadyActive } = await addStreamJob({
      id: video.id,
      s3Key: video.s3Key,
      streamKey,
    });

    if (alreadyActive) {
      return res.status(200).json({
        status: "already_streaming",
        jobId,
        message: "Stream is already active or queued.",
      });
    }

    return res.status(202).json({
      status: "processing_started",
      jobId,
      message: "Stream processing has been queued.",
    });
  } catch (error) {
    console.error("Error in /start-stream:", error);
    return res.status(500).json({ error: "Failed to queue stream job." });
  }
});

app.post("/stop-stream", requireWorkerAuth, async (req, res) => {
  try {
    const { id, userId } = req.body ?? {};
    if (!id || typeof id !== "string") {
      return res.status(400).json({ error: "Missing id" });
    }
    if (!userId || typeof userId !== "string") {
      return res.status(400).json({ error: "Missing userId" });
    }

    const video = await db.video.findUnique({ where: { id } });
    if (!video) {
      return res.status(404).json({ error: "Video not found" });
    }
    if (video.userId !== userId) {
      return res.status(403).json({ error: "Forbidden: video does not belong to user" });
    }

    console.log(`🛑 Stopping stream for video ID: ${id}`);
    await killStreaming(id);

    return res.status(200).json({ status: "stream stopped" });
  } catch (err) {
    console.error("Error in /stop-stream:", err);
    return res.status(500).json({ error: "Failed to stop stream" });
  }
});

const PORT = Number(process.env.PORT) || 4000;
let server: ReturnType<typeof app.listen> | null = null;
let isShuttingDown = false;

async function bootstrap() {
  cleanupStartupDownloads();

  try {
    await reconcileOrphanedStreams();
  } catch (err) {
    console.error("⚠️ Startup reconciliation failed (continuing startup):", err);
  }

  startScheduler();

  server = app.listen(PORT, () => {
    console.log(`🎬 Worker listening on port ${PORT}`);
  });
}

async function shutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n⚠️ Received ${signal}; starting graceful shutdown...`);

  const forceExitTimer = setTimeout(() => {
    console.error("❌ Graceful shutdown timed out; forcing exit.");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  stopScheduler();

  if (server) {
    await new Promise<void>((resolve) => {
      server!.close(() => resolve());
    });
  }

  await stopAllStreams();

  try {
    await db.$disconnect();
  } catch (err) {
    console.error("Error disconnecting Prisma:", err);
  }

  clearTimeout(forceExitTimer);
  console.log("✅ Graceful shutdown complete.");
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

void bootstrap();
