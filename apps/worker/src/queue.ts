import { db } from "@liveit/db";
import { basename } from "node:path";
import { rm, writeFile } from "node:fs/promises";
import type { ChildProcess } from "node:child_process";
import { downloadPlaylist } from "./media.js";
import { startStreaming } from "./stream.js";
interface StreamJob {
  id: string;
  userId: string;
  s3Key: string;
  keys?: string[];
  streamKey: string;
  broadcastId?: string;
  startsAt?: Date;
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
    !job.broadcastId &&
    (running.has(job.id) ||
      [...running.values()].some((v) => v.job.userId === job.userId))
  )
    return false;
  const entry = { job, abort: new AbortController() } as RunningJob;
  if (!job.broadcastId) running.set(job.id, entry);
  entry.done = run(entry);
  return true;
}
async function run(entry: RunningJob) {
  const { job, abort } = entry;
  const files: string[] = [];
  let timeout: NodeJS.Timeout | undefined;
  let check: NodeJS.Timeout | undefined;
  let checking = false;
  let timedOut = false;
  try {
    const deadline = job.startsAt
      ? Math.min(+job.startsAt + 60000, job.endsAt?.getTime() ?? Infinity)
      : Date.now() + 20 * 60 * 1000;
    if (deadline <= Date.now()) throw Error("Missed preparation deadline");
    timeout = setTimeout(() => {
      timedOut = true;
      abort.abort();
    }, deadline - Date.now());
    if (job.broadcastId) {
      const id = job.broadcastId;
      check = setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
          const row = await db.broadcast.findUnique({
            where: { id },
            select: { status: true },
          });
          if (check && row?.status !== "preparing") abort.abort();
        } catch {
          /* The conditional claim still blocks a cancelled booking. */
        } finally {
          checking = false;
        }
      }, 15000);
    }
    files.push(
      ...(await downloadPlaylist(
        [job.s3Key, ...(job.keys ?? [])],
        abort.signal,
      )),
    );
    let file = files[0]!;
    if (files.length > 1) {
      file += ".ffconcat";
      const list = files.map((f) => "file " + basename(f)).join("\n");
      files.push(file);
      await writeFile(file, "ffconcat version 1.0\n" + list + "\n", {
        mode: 0o600,
      });
    }
    clearTimeout(timeout);
    timeout = undefined;
    if (abort.signal.aborted) return;
    if (job.startsAt && job.broadcastId) {
      // Reserve the last second for the database round trip. No ingest before the deadline.
      const at = +job.startsAt;
      async function waitUntil(target: number) {
        while (!abort.signal.aborted && Date.now() < target)
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(10000, target - Date.now())),
          );
      }
      await waitUntil(at - 1000);
      if (check) clearInterval(check);
      check = undefined;
      abort.signal.throwIfAborted();
      const claim = await db.broadcast.updateMany({
        where: { id: job.broadcastId, status: "preparing" },
        data: { status: "starting" },
      });
      if (!claim.count) return;
      await waitUntil(at);
      const previous = [...running.values()].find(
        (v) => v.job.userId === job.userId,
      );
      if (previous?.job.endsAt && +previous.job.endsAt <= at)
        await stopStreamJob(previous.job.id);
      if (
        [...running.values()].some((v) => v.job.userId === job.userId) ||
        Date.now() - at > 60000
      )
        throw Error("Start unavailable");
      running.set(job.id, entry);
    }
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
    if (entry.child && !abort.signal.aborted)
      await db.video
        .updateMany({
          where: { id: job.id, userId: job.userId },
          data: { status: "failed", live_stoppedAt: new Date() },
        })
        .catch(() => {});
  } finally {
    if (check) clearInterval(check);
    check = undefined;
    if (timeout) clearTimeout(timeout);
    if (job.endsAt && abort.signal.aborted && entry.child)
      await db.video
        .updateMany({
          where: { id: job.id, userId: job.userId },
          data: { status: "stopped", live_stoppedAt: new Date() },
        })
        .catch(() => {});
    await Promise.all(
      [...new Set(files)].map((file) =>
        rm(file, { force: true }).catch(() => {}),
      ),
    );
    if (job.broadcastId)
      await db.broadcast
        .updateMany({
          where: { id: job.broadcastId, status: { not: "cancelled" } },
          data: {
            status: abort.signal.aborted && !timedOut ? "stopped" : "failed",
          },
        })
        .catch(() => console.error("Schedule status update failed"));
    if (running.get(job.id) === entry) running.delete(job.id);
  }
}
export async function stopStreamJob(id: string) {
  const entry = running.get(id);
  if (!entry) return;
  entry.abort.abort();
  entry.child?.kill("SIGKILL");
  await entry.done;
}
