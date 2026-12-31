import { randomUUID } from "node:crypto";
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
const root = join(homedir(), "video_downloads");

async function inspect(key: string, signal?: AbortSignal) {
  if (!key.startsWith("uploads/")) throw Error("Invalid media key");
  const source = { Bucket: process.env.AWS_S3_BUCKET!, Key: key };
  const { ETag, ContentLength } = await s3.send(new HeadObjectCommand(source), {
    abortSignal: signal,
  });
  if (!ETag || !ContentLength) throw Error("Missing object metadata");
  return {
    source,
    ETag,
    size: ContentLength,
    path: join(root, randomUUID() + ".mp4"),
  };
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

let reservedBytes = 0;
const minimumFree = Math.max(
  0,
  Number(process.env.MEDIA_FREE_BYTES) || 1024 ** 3,
);
// Reserve each job independently, even when another job uses the same S3 key.
function reserve(items: Media[]) {
  const stat = fs.statfsSync(root);
  const bytes = items.reduce((sum, item) => sum + item.size, 0);
  if (stat.bavail * stat.bsize < minimumFree + reservedBytes + bytes)
    throw Error("Insufficient media storage");
  reservedBytes += bytes;
  return () => {
    reservedBytes -= bytes;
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
  return entries;
}

export async function downloadPlaylist(keys: string[], signal: AbortSignal) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const media = await metadata(keys, signal);
  signal.throwIfAborted();
  const release = reserve(media);
  try {
    await transfer(media, signal);
    const paths = new Map(media.map((item) => [item.source.Key, item.path]));
    return keys.map((key) => paths.get(key)!);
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
          const item = media[index]!;
          return retry(() => populate(item, signal), signal).then(
            () => item.path,
          );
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
}

export async function preparationTime(keys: string[], start: Date) {
  const items = await metadata(keys, AbortSignal.timeout(120000));
  const bytes = items.reduce((total, item) => total + item.size, 0);
  const mbps = Math.max(1, Number(process.env.MEDIA_DOWNLOAD_MBPS) || 100);
  const transferMs = Math.ceil((bytes * 8) / (mbps * 1000));
  return new Date(+start - Math.ceil(transferMs * 1.5) - 60000);
}
