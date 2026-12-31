import { db } from "@liveit/db";
import { downloadVideo, isStreamActive, startStreaming } from "./stream.js";
import { cleanupFileSafe } from "./watchdog.js";

export interface StreamJob {
  id: string; // Video ID
  s3Key: string;
  streamKey: string;
  jobId?: number; // Existing VideoJob ID if already persisted (e.g. scheduled job)
}

interface QueuedStreamJob extends StreamJob {
  jobId: number;
}

const jobQueue: QueuedStreamJob[] = [];
const queuedVideoIds = new Set<string>();
let isProcessing = false;

export function isJobQueued(videoId: string): boolean {
  return queuedVideoIds.has(videoId);
}

/**
 * Reconciles any orphaned DB rows left behind by a previous worker crash/restart
 * so the UI never displays phantom live streams.
 */
export async function reconcileOrphanedStreams(): Promise<{
  videosReconciled: number;
  jobsReconciled: number;
}> {
  const [videoResult, jobResult] = await Promise.all([
    db.video.updateMany({
      where: { status: "streaming" },
      data: { status: "stopped", live_stoppedAt: new Date() },
    }),
    db.videoJob.updateMany({
      where: { status: "processing" },
      data: { status: "failed" },
    }),
  ]);

  console.log(
    `🔄 Startup reconciliation: ${videoResult.count} orphaned streaming video(s) marked stopped, ${jobResult.count} stuck processing job(s) marked failed.`
  );

  return {
    videosReconciled: videoResult.count,
    jobsReconciled: jobResult.count,
  };
}

/**
 * Persists a pending VideoJob row (unless jobId was already created, e.g. by a schedule)
 * and queues the stream for execution.
 */
export async function addStreamJob(
  job: StreamJob
): Promise<{ jobId: number; alreadyActive: boolean }> {
  if (isStreamActive(job.id) || queuedVideoIds.has(job.id)) {
    console.log(`⚠️ Video ${job.id} is already streaming or queued; skipping duplicate enqueue.`);
    return { jobId: job.jobId ?? -1, alreadyActive: true };
  }

  let jobId = job.jobId;
  if (jobId === undefined) {
    const created = await db.videoJob.create({
      data: {
        videoId: job.id,
        s3Key: job.s3Key,
        status: "pending",
      },
    });
    jobId = created.id;
  }

  const queuedJob: QueuedStreamJob = {
    ...job,
    jobId,
  };

  queuedVideoIds.add(job.id);
  jobQueue.push(queuedJob);
  console.log(
    `📥 Added job #${jobId} for video ${job.id} to queue. Queue size: ${jobQueue.length}`
  );

  void processQueue();
  return { jobId, alreadyActive: false };
}

async function processQueue(): Promise<void> {
  if (isProcessing || jobQueue.length === 0) {
    return;
  }

  isProcessing = true;
  const job = jobQueue.shift();

  if (!job) {
    isProcessing = false;
    return;
  }

  console.log(`🛠️ Processing job #${job.jobId} for video ${job.id}...`);
  let localPath: string | null = null;

  try {
    await db.videoJob.update({
      where: { id: job.jobId },
      data: { status: "processing" },
    });

    console.log(`⬇️ Downloading video for job #${job.jobId} (${job.id})...`);
    localPath = await downloadVideo(job.s3Key);

    console.log(`▶️ Starting stream for job #${job.jobId} (${job.id})...`);
    startStreaming(job.id, job.streamKey, localPath, { jobId: job.jobId });

    await db.video.updateMany({
      where: { id: job.id },
      data: { status: "streaming", live_startedAt: new Date() },
    });

    console.log(`✅ Stream started for job #${job.jobId} (video ${job.id}).`);
  } catch (error) {
    console.error(`❌ Job #${job.jobId} failed for video ${job.id}:`, error);
    if (localPath) {
      cleanupFileSafe(localPath);
    }
    try {
      await Promise.all([
        db.video.updateMany({
          where: { id: job.id },
          data: { status: "failed", live_stoppedAt: new Date() },
        }),
        db.videoJob.updateMany({
          where: { id: job.jobId },
          data: { status: "failed" },
        }),
      ]);
    } catch (dbError) {
      console.error(
        `Failed to update DB status to 'failed' for job #${job.jobId} (video ${job.id}):`,
        dbError
      );
    }
  } finally {
    queuedVideoIds.delete(job.id);
    isProcessing = false;
    if (jobQueue.length > 0) {
      setTimeout(() => void processQueue(), 500);
    }
  }
}
