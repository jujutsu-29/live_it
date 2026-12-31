import { db } from "@liveit/db";
import { Router, type Request, type Router as ExpressRouter } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { timingSafeEqual, randomUUID } from "node:crypto";
import fs from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({ region: process.env.AWS_REGION });
const root = path.join(os.homedir(), "playlist_downloads");
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const keyPattern = /^[A-Za-z0-9_-]{10,200}$/;
const valid = (id: unknown): id is string => typeof id === "string" && idPattern.test(id);

interface Running { userId: string; abort: AbortController; dir: string; child?: ChildProcess; done?: Promise<void> }
const running = new Map<string, Running>();

/** Quote a path for the ffmpeg concat list file. */
const concatEntry = (file: string) => `file '${file.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;

function authorized(req: Request): boolean {
  const expected = Buffer.from("Bearer " + (process.env.WORKER_TOKEN || ""));
  const presented = Buffer.from(req.headers.authorization || "");
  return !!process.env.WORKER_TOKEN && expected.length === presented.length && timingSafeEqual(expected, presented);
}

async function download(s3Key: string, dest: string, signal: AbortSignal) {
  if (!s3Key.startsWith("uploads/")) throw new Error("Invalid object key");
  const res = await s3.send(new GetObjectCommand({ Bucket: process.env.AWS_S3_BUCKET!, Key: s3Key }), { abortSignal: signal });
  if (!res.Body) throw new Error("Missing object body");
  await pipeline(res.Body as Readable, fs.createWriteStream(dest, { mode: 0o600 }), { signal });
}

function startFfmpeg(streamKey: string, listFile: string, loop: boolean): ChildProcess {
  // Re-encode to uniform parameters so track boundaries are seamless; the concat demuxer
  // keeps timestamps continuous and -stream_loop -1 restarts the list forever.
  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-re"];
  if (loop) args.push("-stream_loop", "-1");
  args.push(
    "-f", "concat", "-safe", "0", "-i", listFile,
    "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30",
    "-c:v", "libx264", "-preset", "veryfast", "-b:v", "3000k", "-maxrate", "3000k", "-bufsize", "6000k",
    "-g", "60", "-keyint_min", "60", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-f", "flv", `rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`,
  );
  // Output is silenced: ingest URL contains the secret stream key.
  return spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "ignore"] });
}

async function setStatus(id: string, userId: string, status: "idle" | "live" | "failed") {
  await db.playlist.updateMany({ where: { id, userId }, data: { status } }).catch(() => {});
}

async function run(id: string, entry: Running, items: { s3Key: string }[], streamKey: string, loop: boolean) {
  const { abort, dir, userId } = entry;
  let timeout: NodeJS.Timeout | undefined;
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    timeout = setTimeout(() => abort.abort(), 60 * 60 * 1000);
    const files: string[] = [];
    for (const [i, item] of items.entries()) {
      const dest = path.join(dir, `${String(i).padStart(4, "0")}.mp4`);
      await download(item.s3Key, dest, abort.signal);
      files.push(dest);
    }
    clearTimeout(timeout); timeout = undefined;
    if (abort.signal.aborted) return;
    const listFile = path.join(dir, "list.txt");
    await writeFile(listFile, files.map(concatEntry).join("\n") + "\n", { mode: 0o600 });
    const child = startFfmpeg(streamKey, listFile, loop);
    entry.child = child;
    const exited = new Promise<void>((resolve, reject) => { child.once("error", reject); child.once("close", () => resolve()); });
    void exited.catch(() => {});
    await new Promise<void>((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
    if (abort.signal.aborted) { child.kill("SIGKILL"); await exited.catch(() => {}); return; }
    await setStatus(id, userId, "live");
    await exited;
    await setStatus(id, userId, abort.signal.aborted || !loop ? "idle" : "failed");
  } catch {
    entry.child?.kill("SIGKILL");
    await setStatus(id, userId, abort.signal.aborted ? "idle" : "failed");
  } finally {
    if (timeout) clearTimeout(timeout);
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    running.delete(id);
  }
}

export async function stopPlaylistJob(id: string) {
  const entry = running.get(id);
  if (!entry) return;
  entry.abort.abort();
  entry.child?.kill("SIGKILL");
  await entry.done;
}

async function stopAll() {
  await Promise.all([...running.keys()].map(stopPlaylistJob));
}
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => { void stopAll().finally(() => process.exit(0)); });
process.once("exit", () => { for (const e of running.values()) { e.child?.kill("SIGKILL"); try { fs.rmSync(e.dir, { recursive: true, force: true }); } catch {} } });

export const playlistRouter: ExpressRouter = Router();

playlistRouter.use((req, res, next) => {
  if (!authorized(req)) { res.status(401).json({ error: "Unauthorized" }); return; }
  next();
});

playlistRouter.post("/start-playlist", async (req, res) => {
  try {
    const { id, userId, streamKey } = req.body || {};
    if (!valid(id) || !valid(userId)) { res.status(400).json({ error: "Invalid request" }); return; }
    if (typeof streamKey !== "string" || !keyPattern.test(streamKey)) { res.status(400).json({ error: "Invalid stream key" }); return; }
    const playlist = await db.playlist.findFirst({
      where: { id, userId },
      include: { items: { orderBy: { position: "asc" }, include: { video: { select: { s3Key: true, userId: true } } } } },
    });
    if (!playlist) { res.status(404).json({ error: "Playlist not found" }); return; }
    const items = playlist.items
      .filter(i => i.video.userId === userId && i.video.s3Key && i.video.s3Key.startsWith(`uploads/${userId}/sg-`))
      .map(i => ({ s3Key: i.video.s3Key as string }));
    if (!items.length) { res.status(400).json({ error: "Playlist has no playable videos" }); return; }
    if (running.has(id) || [...running.values()].some(r => r.userId === userId)) {
      res.status(409).json({ error: "A playlist is already active" }); return;
    }
    const entry: Running = { userId, abort: new AbortController(), dir: path.join(root, randomUUID()) };
    running.set(id, entry);
    entry.done = run(id, entry, items, streamKey, playlist.loopMode === "loop");
    res.status(202).json({ status: "processing_started" });
  } catch { res.status(500).json({ error: "Failed to start playlist" }); }
});

playlistRouter.post("/stop-playlist", async (req, res) => {
  try {
    const { id, userId } = req.body || {};
    if (!valid(id) || !valid(userId)) { res.status(400).json({ error: "Invalid request" }); return; }
    const playlist = await db.playlist.findFirst({ where: { id, userId }, select: { id: true } });
    if (!playlist) { res.status(404).json({ error: "Playlist not found" }); return; }
    await stopPlaylistJob(id);
    await setStatus(id, userId, "idle");
    res.json({ status: "playlist stopped" });
  } catch { res.status(500).json({ error: "Failed to stop playlist" }); }
});
