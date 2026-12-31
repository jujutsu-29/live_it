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

const s3 = new S3Client({ region: process.env.AWS_REGION });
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
    if (fs.statSync(temp).size !== media.size) throw Error("Incomplete media");
    fs.renameSync(temp, media.path);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export async function downloadVideo(key: string, signal?: AbortSignal) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const media = await inspect(key, signal);
  while (
    fs.statSync(media.path, { throwIfNoEntry: false })?.size !== media.size
  ) {
    signal?.throwIfAborted();
    const pending = writing.get(media.path);
    if (pending) {
      await pending.catch(() => {});
      continue;
    }
    const task = populate(media, signal);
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

export async function downloadPlaylist(keys: string[], signal: AbortSignal) {
  const files: string[] = [];
  let cursor = 0;
  let failure: unknown;
  async function worker() {
    while (cursor < keys.length && !failure) {
      const index = cursor++;
      try {
        files[index] = await limited(() => {
          signal.throwIfAborted();
          return downloadVideo(keys[index]!, signal);
        });
      } catch (e) {
        failure = e;
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, keys.length) }, worker),
  );
  if (failure) {
    for (const file of files) if (file) fs.rmSync(file, { force: true });
    throw failure;
  }
  return files;
}
