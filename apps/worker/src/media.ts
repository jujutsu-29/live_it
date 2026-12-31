import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import {
  S3Client,
  HeadObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";

import { setTimeout as delay } from "node:timers/promises";

async function retry<T>(operation: () => Promise<T>, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      signal.throwIfAborted();
      const e = error as {
        code?: string;
        name?: string;
        $metadata?: { httpStatusCode?: number };
        $retryable?: unknown;
      };
      const status = e?.$metadata?.httpStatusCode ?? 0;
      const transient =
        status >= 500 ||
        status === 408 ||
        status === 429 ||
        e?.$retryable ||
        [
          "ECONNRESET",
          "ECONNREFUSED",
          "ETIMEDOUT",
          "EAI_AGAIN",
          "EPIPE",
          "ERR_STREAM_PREMATURE_CLOSE",
          "SHORT_READ",
        ].includes(e?.code ?? "") ||
        ["TimeoutError", "RequestTimeout", "SlowDown"].includes(e?.name ?? "");
      if (!transient || attempt >= 2) throw error;
      await delay(500 * 2 ** attempt + Math.random() * 250, undefined, {
        signal,
      });
    }
  }
}

const s3 = new S3Client({ maxAttempts: 1, region: process.env.AWS_REGION });
const root = join(homedir(), "video_downloads", "cache");
const writing = new Map<string, Promise<void>>();

async function inspect(key: string, signal?: AbortSignal) {
  if (!key.startsWith("uploads/")) throw Error("Invalid media key");
  const source = { Bucket: process.env.AWS_S3_BUCKET!, Key: key };
  const { ETag, ContentLength } = await s3.send(new HeadObjectCommand(source), {
    abortSignal: signal,
  });
  if (!ETag || !ContentLength) throw Error("Missing object metadata");
  const id = createHash("sha256")
    .update(JSON.stringify([source, ETag]))
    .digest("hex");
  return { source, ETag, size: ContentLength, path: join(root, id + ".cache") };
}

type Media = Awaited<ReturnType<typeof inspect>>;
async function populate(media: Media, signal?: AbortSignal) {
  const temp = join(root, randomUUID() + ".part");
  try {
    const response = await s3.send(
      new GetObjectCommand({ ...media.source, IfMatch: media.ETag }),
      { abortSignal: signal },
    );
    if (!response.Body) throw Error("Missing object body");
    await pipeline(
      response.Body as Readable,
      fs.createWriteStream(temp, { mode: 0o600, flags: "wx" }),
      { signal },
    );
    if (fs.statSync(temp).size !== media.size)
      throw Object.assign(Error("Incomplete media"), { code: "SHORT_READ" });
    fs.renameSync(temp, media.path);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

async function acquire(media: Media, signal: AbortSignal) {
  while (
    fs.statSync(media.path, { throwIfNoEntry: false })?.size !== media.size
  ) {
    signal?.throwIfAborted();
    const pending = writing.get(media.path);
    if (pending) {
      await pending.catch(() => {});
      continue;
    }
    const task = retry(() => populate(media, signal), signal);
    writing.set(media.path, task);
    try {
      await task;
    } finally {
      writing.delete(media.path);
    }
  }
  signal?.throwIfAborted();
  // Each playback owns a hard link. Removing a cache entry cannot truncate a live stream.
  const file = join(root, randomUUID() + ".mp4");
  fs.utimesSync(media.path, new Date(), new Date());
  fs.linkSync(media.path, file);
  return file;
}

const limit = Math.max(
  1,
  Math.min(12, Math.floor(Number(process.env.MEDIA_CONCURRENCY) || 3)),
);
const waiting: Array<() => void> = [];
let slots = limit;
async function limited<T>(operation: () => Promise<T>) {
  if (slots) slots--;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await operation();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else slots++;
  }
}

const reservations = new Map<string, { media: Media; users: number }>();
const minimumFree = Math.max(
  0,
  Number(process.env.MEDIA_FREE_BYTES) || 1024 ** 3,
);
function cached(item: Media) {
  return fs.statSync(item.path, { throwIfNoEntry: false })?.size === item.size;
}
function remaining() {
  const stat = fs.statfsSync(root);
  return stat.bavail * stat.bsize;
}
// Admission is synchronous so two jobs cannot both spend the same free space.
function reserve(items: Media[]) {
  const unique = new Map(items.map((item) => [item.path, item]));
  for (const [path, { media }] of reservations) unique.set(path, media);
  let needed = minimumFree;
  for (const item of unique.values()) if (!cached(item)) needed += item.size;
  let free = remaining();
  const candidates = fs
    .readdirSync(root)
    .filter((name) => name.endsWith(".cache"))
    .map((name) => join(root, name))
    .filter((path) => !unique.has(path))
    .map((path) => ({ path, stat: fs.statSync(path) }))
    .filter(({ stat }) => stat.nlink === 1)
    .sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs);
  for (const { path, stat } of candidates) {
    if (free >= needed && Date.now() - stat.mtimeMs < 8 * 86400000) break;
    fs.unlinkSync(path);
    free = remaining();
  }
  if (free < needed) throw Error("Insufficient media storage");
  for (const media of items) {
    const ref = reservations.get(media.path) ?? { media, users: 0 };
    ref.users++;
    reservations.set(media.path, ref);
  }
  return () => {
    for (const { path } of items) {
      const ref = reservations.get(path)!;
      if (--ref.users === 0) reservations.delete(path);
    }
  };
}

async function metadata(keys: string[], signal: AbortSignal) {
  const unique = [...new Set(keys)];
  const entries = await Promise.all(
    unique.map((key) =>
      limited(() => {
        signal.throwIfAborted();
        return retry(() => inspect(key, signal), signal);
      }),
    ),
  );
  const byKey = new Map(entries.map((item) => [item.source.Key, item]));
  return keys.map((key) => byKey.get(key)!);
}

export async function downloadPlaylist(keys: string[], signal: AbortSignal) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const media = await metadata(keys, signal);
  signal.throwIfAborted();
  const release = reserve(media);
  try {
    return await transfer(media, signal);
  } finally {
    release();
  }
}
async function transfer(media: Media[], signal: AbortSignal) {
  const files: string[] = [];
  let cursor = 0;
  let failure: unknown;
  async function worker() {
    while (cursor < media.length && !failure) {
      const index = cursor++;
      try {
        files[index] = await limited(() => {
          signal.throwIfAborted();
          return acquire(media[index]!, signal);
        });
      } catch (e) {
        failure = e;
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, media.length) }, worker),
  );
  if (failure) {
    for (const file of files) if (file) fs.rmSync(file, { force: true });
    throw failure;
  }
  return files;
}

// Budget for a cold cache. Files may be evicted or another worker may claim the booking.
export async function preparationTime(keys: string[], start: Date) {
  const items = await metadata([...new Set(keys)], AbortSignal.timeout(120000));
  const bytes = items.reduce((total, item) => total + item.size, 0);
  const mbps = Math.max(1, Number(process.env.MEDIA_DOWNLOAD_MBPS) || 100);
  const transferMs = Math.ceil((bytes * 8) / (mbps * 1000));
  return new Date(+start - Math.ceil(transferMs * 1.5) - 60000);
}
