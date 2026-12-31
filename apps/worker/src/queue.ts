import { db } from "@liveit/db";
import { rm } from "node:fs/promises";
import type { ChildProcess } from "node:child_process";
import { downloadVideo, startStreaming } from "./stream.js";
interface StreamJob {
  id: string;
  userId: string;
  s3Key: string;
  streamKey: string;
  broadcastId?: string;
  endsAt?: Date | null;
}
interface RunningJob {
  job: StreamJob;
  abort: AbortController;
  child?: ChildProcess;
  done?: Promise<void>;
}
const running = new Map<string, RunningJob>();
export function hasStreamJob(id: string) {
  return running.has(id);
}
export function addStreamJob(job: StreamJob): boolean {
  if (
    running.has(job.id) ||
    [...running.values()].some((v) => v.job.userId === job.userId)
  )
    return false;
  const entry = { job, abort: new AbortController() } as RunningJob;
  running.set(job.id, entry);
  entry.done = run(entry);
  return true;
}
async function run(entry: RunningJob) {
  const { job, abort } = entry;
  let file: string | undefined;
  let timeout: NodeJS.Timeout | undefined;
  try {
    timeout = setTimeout(() => abort.abort(), 20 * 60 * 1000);
    file = await downloadVideo(job.s3Key, abort.signal);
    clearTimeout(timeout);
    timeout = undefined;
    if (abort.signal.aborted) return;
    if (job.endsAt) {
      const stopAt = +job.endsAt;
      if (stopAt <= Date.now()) throw Error("End time passed");
      function arm() {
        const remaining = stopAt - Date.now();
        if (remaining > 0)
          timeout = setTimeout(arm, Math.min(remaining, 2147483647));
        else {
          abort.abort();
          entry.child?.kill("SIGKILL");
        }
      }
      arm();
    }
    const child = startStreaming(job.streamKey, file);
    entry.child = child;
    const exited = new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", () => resolve());
    });
    // Attach a handler immediately to avoid unhandled spawn failures.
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
    await db.video.updateMany({
      where: { id: job.id, userId: job.userId },
      data: {
        status: "streaming",
        live_startedAt: new Date(),
        live_stoppedAt: null,
      },
    });
    if (job.broadcastId)
      await db.broadcast.update({
        where: { id: job.broadcastId },
        data: { status: "streaming" },
      });
    await exited;
    if (!abort.signal.aborted)
      await db.video.updateMany({
        where: { id: job.id, userId: job.userId },
        data: { status: "failed", live_stoppedAt: new Date() },
      });
  } catch {
    if (entry.child && !entry.child.killed) entry.child.kill("SIGKILL");
    if (!abort.signal.aborted)
      await db.video
        .updateMany({
          where: { id: job.id, userId: job.userId },
          data: { status: "failed", live_stoppedAt: new Date() },
        })
        .catch(() => {});
  } finally {
    if (timeout) clearTimeout(timeout);
    if (job.endsAt && abort.signal.aborted && entry.child)
      await db.video
        .updateMany({
          where: { id: job.id, userId: job.userId },
          data: { status: "stopped", live_stoppedAt: new Date() },
        })
        .catch(() => {});
    if (file) await rm(file, { force: true }).catch(() => {});
    if (job.broadcastId)
      await db.broadcast
        .update({
          where: { id: job.broadcastId },
          data: { status: abort.signal.aborted ? "stopped" : "failed" },
        })
        .catch(() => console.error("Schedule status update failed"));
    running.delete(job.id);
  }
}
export async function stopStreamJob(id: string) {
  const entry = running.get(id);
  if (!entry) return;
  entry.abort.abort();
  entry.child?.kill("SIGKILL");
  await entry.done;
}
