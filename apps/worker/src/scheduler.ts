import crypto from "crypto";
import { db } from "@liveit/db";
import { addStreamJob, isJobQueued } from "./queue.js";
import { isStreamActive, killStreaming } from "./stream.js";

const IV_LENGTH = 16;
const DEFAULT_POLL_INTERVAL_MS = 30_000;

let schedulerTimer: NodeJS.Timeout | null = null;
let isPolling = false;

/**
 * Decrypts a stored User.streamKey using the same AES-GCM scheme as apps/live_it/lib/actions/crypto.ts.
 * Stored format: "<ivHex>:<authTagHex>:<encryptedHex>"
 */
export function decryptStreamKey(encryptedText: string): string {
  const algorithm = process.env.ALGORITHM || "aes-256-gcm";
  const rawKey = process.env.STREAM_KEY_ENCRYPTION_KEY;

  if (!rawKey) {
    throw new Error("STREAM_KEY_ENCRYPTION_KEY environment variable is not set");
  }

  const parts = encryptedText.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted streamKey format: expected iv:authTag:data");
  }

  const iv = Buffer.from(parts[0]!, "hex");
  const authTag = Buffer.from(parts[1]!, "hex");
  const encryptedData = parts[2]!;

  if (iv.length !== IV_LENGTH) {
    throw new Error("Invalid IV length in encrypted streamKey");
  }

  const key = Buffer.from(rawKey, "hex");
  const decipher = crypto.createDecipheriv(algorithm, key, iv) as crypto.DecipherGCM;
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedData, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

export async function pollScheduledStreams(): Promise<void> {
  if (isPolling) return;
  isPolling = true;

  try {
    const now = new Date();

    // 1. Start due scheduled VideoJobs (pending job, active video, live_startedAt <= now)
    const dueJobs = await db.videoJob.findMany({
      where: {
        status: "pending",
        video: {
          status: "active",
          live_startedAt: { lte: now },
        },
      },
      include: {
        video: {
          include: {
            user: {
              select: { id: true, streamKey: true },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    for (const job of dueJobs) {
      const video = job.video;

      // Skip if already expired before it could start
      if (video.live_stoppedAt && video.live_stoppedAt <= now) {
        console.warn(
          `⏰ Scheduled job #${job.id} (video ${video.id}) already past live_stoppedAt; marking done.`
        );
        await db.videoJob.update({
          where: { id: job.id },
          data: { status: "done" },
        });
        await db.video.update({
          where: { id: video.id },
          data: { status: "stopped" },
        });
        continue;
      }

      if (isStreamActive(video.id) || isJobQueued(video.id)) {
        continue;
      }

      if (!video.s3Key) {
        console.error(`❌ Scheduled job #${job.id} missing s3Key for video ${video.id}.`);
        await db.videoJob.update({
          where: { id: job.id },
          data: { status: "failed" },
        });
        await db.video.update({
          where: { id: video.id },
          data: { status: "failed" },
        });
        continue;
      }

      const encryptedKey = video.user?.streamKey;
      if (!encryptedKey) {
        console.error(
          `❌ Scheduled job #${job.id} cannot start: user ${video.userId} has no streamKey.`
        );
        await db.videoJob.update({
          where: { id: job.id },
          data: { status: "failed" },
        });
        await db.video.update({
          where: { id: video.id },
          data: { status: "failed" },
        });
        continue;
      }

      let streamKey: string;
      try {
        streamKey = decryptStreamKey(encryptedKey);
        if (!streamKey) {
          throw new Error("Decrypted streamKey is empty");
        }
      } catch (err) {
        console.error(
          `❌ Failed to decrypt streamKey for scheduled job #${job.id} (video ${video.id}):`,
          err
        );
        await db.videoJob.update({
          where: { id: job.id },
          data: { status: "failed" },
        });
        await db.video.update({
          where: { id: video.id },
          data: { status: "failed" },
        });
        continue;
      }

      console.log(`⏰ Enqueuing due scheduled job #${job.id} for video ${video.id}`);
      await addStreamJob({
        id: video.id,
        s3Key: video.s3Key,
        streamKey,
        jobId: job.id,
      });
    }

    // 2. Auto-stop streaming videos whose live_stoppedAt <= now
    const expiredStreams = await db.video.findMany({
      where: {
        status: "streaming",
        live_stoppedAt: { lte: now },
      },
      select: { id: true },
    });

    for (const video of expiredStreams) {
      console.log(`⏰ Auto-stopping scheduled stream for video ${video.id} (live_stoppedAt reached).`);
      await killStreaming(video.id);
    }
  } catch (error) {
    console.error("❌ Scheduler poll error:", error);
  } finally {
    isPolling = false;
  }
}

export function startScheduler(intervalMs = DEFAULT_POLL_INTERVAL_MS): void {
  if (schedulerTimer) return;
  console.log(`⏰ Stream scheduler started (polling every ${intervalMs}ms).`);
  // Run an initial check shortly after startup, then on interval
  void pollScheduledStreams();
  schedulerTimer = setInterval(() => {
    void pollScheduledStreams();
  }, intervalMs);
}

export function stopScheduler(): void {
  if (!schedulerTimer) return;
  clearInterval(schedulerTimer);
  schedulerTimer = null;
  console.log("⏰ Stream scheduler stopped.");
}
