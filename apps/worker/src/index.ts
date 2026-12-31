import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import express, { Request, Response, NextFunction } from "express";

import { db } from "@liveit/db";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
import {
  isStreamActive,
  cleanupStartupDownloads,
  getActiveStreamCount,
  killStreaming,
  stopAllStreams,
} from "./stream.js";
import { isJobQueued,addStreamJob, reconcileOrphanedStreams } from "./queue.js";
import { startScheduler, stopScheduler } from "./scheduler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const app = express();
app.disable("x-powered-by")
app.use(express.json({limit:"16kb"}))
const s3=new S3Client({region:process.env.AWS_REGION})
function owned(key:string,userId:string){return key.startsWith("uploads/"+userId+"/sg-")}
function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireWorkerAuth(req: Request, res: Response, next: NextFunction) {
  const expectedToken = process.env.WORKER_TOKEN;

  if (!expectedToken) return res.status(503).json({error:"Worker authentication is not configured"});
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

app.post("/health",requireWorkerAuth,async(_req,res)=>{
try{await db.$queryRaw`SELECT 1`;res.json({ready:true})}catch{res.status(503).json({error:"Database unavailable"})}
})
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

    if(isJobQueued(id)||isStreamActive(id)||video.status==="streaming")return res.status(409).json({error:"Stop the stream first"})
    if(video.s3Key&&!owned(video.s3Key,userId))return res.status(409).json({error:"Legacy video requires migration"})
    for(const key of [video.s3Key,video.thumbnail]){
      if(key&&owned(key,userId))await s3.send(new DeleteObjectCommand({Bucket:process.env.AWS_S3_BUCKET!,Key:key}))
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
    if (!video.s3Key||!owned(video.s3Key,userId)||!/^[A-Za-z0-9_-]{10,200}$/.test(streamKey)) {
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

  server = app.listen(PORT, "127.0.0.1", () => {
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
