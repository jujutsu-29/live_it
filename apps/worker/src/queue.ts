import { db } from "@liveit/db";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import type { ChildProcess } from "node:child_process";
import { downloadPlaylist } from "./media.js";
import { startStreaming, type StreamTarget } from "./stream.js";
import type { WorkerOverlayConfig } from "./overlays/ffmpeg-filters.js";

const MAX_WATERMARK_BYTES = 2 * 1024 * 1024;
const FREE_MINUTES_LIMIT = 600;
const USAGE_TICK_MS = 60_000;
const MIN_FLUSH_MS = 15_000;

type QuotaDelegate = {
  upsert(args: {
    where: { quotaKey: string };
    create: {
      quotaKey: string;
      keyType: string;
      freeMinutesUsed: number;
      paidMinutesUsed: number;
      lastUserId: string;
      lastStreamedAt: Date;
    };
    update: {
      freeMinutesUsed?: { increment: number };
      paidMinutesUsed?: { increment: number };
      lastUserId: string;
      lastStreamedAt: Date;
    };
    select: { freeMinutesUsed: true };
  }): Promise<{ freeMinutesUsed: number }>;
};

type SubscriptionDelegate = {
  findUnique(args: {
    where: { userId: string };
    select: { status: true; planId: true };
  }): Promise<{ status: string; planId: string } | null>;
};

function getQuotaDelegate(): QuotaDelegate | undefined {
  return (db as unknown as { channelQuotaUsage?: QuotaDelegate })
    .channelQuotaUsage;
}

function getSubscriptionDelegate(): SubscriptionDelegate | undefined {
  return (db as unknown as { subscription?: SubscriptionDelegate })
    .subscription;
}

async function recordElapsedMinutes(
  userId: string,
  minutes: number,
  isPaid: boolean,
  youtubeChannelId: string | null,
): Promise<number> {
  if (minutes <= 0) return 0;
  const quota = getQuotaDelegate();
  if (!quota) return 0;
  const targets: Array<{ quotaKey: string; keyType: string }> = [
    { quotaKey: `user:${userId}`, keyType: "user" },
  ];
  if (youtubeChannelId) {
    targets.push({ quotaKey: `youtube:${youtubeChannelId}`, keyType: "youtube" });
  }
  const now = new Date();
  let maxFreeMinutesUsed = 0;
  for (const { quotaKey, keyType } of targets) {
    try {
      const row = await quota.upsert({
        where: { quotaKey },
        create: {
          quotaKey,
          keyType,
          freeMinutesUsed: isPaid ? 0 : minutes,
          paidMinutesUsed: isPaid ? minutes : 0,
          lastUserId: userId,
          lastStreamedAt: now,
        },
        update: {
          ...(isPaid
            ? { paidMinutesUsed: { increment: minutes } }
            : { freeMinutesUsed: { increment: minutes } }),
          lastUserId: userId,
          lastStreamedAt: now,
        },
        select: { freeMinutesUsed: true },
      });
      if (!isPaid && row.freeMinutesUsed > maxFreeMinutesUsed) {
        maxFreeMinutesUsed = row.freeMinutesUsed;
      }
    } catch {
      // Transient DB hiccups must never crash an active broadcast.
    }
  }
  return maxFreeMinutesUsed;
}

function isSafeHttpsWatermarkUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function downloadWatermarkImage(
  url: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  if (!isSafeHttpsWatermarkUrl(url)) return undefined;
  try {
    const res = await fetch(url, { signal, redirect: "error" });
    if (!res.ok) return undefined;
    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    const ext = contentType.includes("webp")
      ? "webp"
      : contentType.includes("jpeg") || contentType.includes("jpg")
        ? "jpg"
        : "png";
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_WATERMARK_BYTES) return undefined;
    const dest = join(tmpdir(), `permarelay-wm-${randomUUID()}.${ext}`);
    await writeFile(dest, buf, { mode: 0o600 });
    return dest;
  } catch {
    return undefined;
  }
}

interface StreamJob {
  id: string;
  userId: string;
  s3Key: string;
  keys?: string[];
  streamKey: string;
  title?: string;
  overlayConfig?: WorkerOverlayConfig;
  destinations?: StreamTarget[];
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
  let usageTimer: NodeJS.Timeout | undefined;
  let usageTicking = false;
  let usageTicks = 0;
  let streamStartedAt: number | undefined;
  let lastUsageTickAt: number | undefined;
  let usageMeta: { isPaid: boolean; youtubeChannelId: string | null } | undefined;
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
    let watermarkPath: string | undefined;
    if (
      job.overlayConfig?.enabled &&
      job.overlayConfig.watermark?.enabled &&
      job.overlayConfig.watermark.url
    ) {
      watermarkPath = await downloadWatermarkImage(
        job.overlayConfig.watermark.url,
        abort.signal,
      );
      if (watermarkPath) files.push(watermarkPath);
    }
    const child = startStreaming(job.streamKey, file, {
      overlayConfig: job.overlayConfig,
      watermarkPath,
      currentTrackTitle: job.title,
      destinations: job.destinations,
    });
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
    let isPaid = false;
    let youtubeChannelId: string | null = null;
    try {
      const subscriptionDelegate = getSubscriptionDelegate();
      const [subscription, ytAccount] = await Promise.all([
        subscriptionDelegate
          ? subscriptionDelegate.findUnique({
              where: { userId: job.userId },
              select: { status: true, planId: true },
            })
          : Promise.resolve(null),
        db.account.findFirst({
          where: { userId: job.userId, provider: "youtube-live" },
          select: { providerAccountId: true },
        }),
      ]);
      isPaid =
        Boolean(subscription) &&
        (subscription!.status === "active" ||
          subscription!.status === "trialing") &&
        subscription!.planId !== "free";
      youtubeChannelId = ytAccount?.providerAccountId ?? null;
    } catch {
      // Default to free tier / no channel key if lookup fails transiently.
    }
    streamStartedAt = Date.now();
    lastUsageTickAt = streamStartedAt;
    usageMeta = { isPaid, youtubeChannelId };
    usageTimer = setInterval(async () => {
      if (usageTicking || abort.signal.aborted) return;
      usageTicking = true;
      try {
        lastUsageTickAt = Date.now();
        usageTicks += 1;
        const freeUsed = await recordElapsedMinutes(
          job.userId,
          1,
          isPaid,
          youtubeChannelId,
        );
        if (!isPaid && freeUsed >= FREE_MINUTES_LIMIT) {
          abort.abort();
          entry.child?.kill("SIGKILL");
        }
      } finally {
        usageTicking = false;
      }
    }, USAGE_TICK_MS);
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
    if (usageTimer) clearInterval(usageTimer);
    usageTimer = undefined;
    if (streamStartedAt !== undefined && usageMeta) {
      const now = Date.now();
      const elapsedMs = now - streamStartedAt;
      const remainingMs = now - (lastUsageTickAt ?? streamStartedAt);
      if (
        remainingMs >= MIN_FLUSH_MS ||
        (elapsedMs >= MIN_FLUSH_MS && usageTicks === 0)
      ) {
        const minutesToFlush = Math.max(
          1,
          Math.round(remainingMs / USAGE_TICK_MS),
        );
        await recordElapsedMinutes(
          job.userId,
          minutesToFlush,
          usageMeta.isPaid,
          usageMeta.youtubeChannelId,
        );
      }
    }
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
