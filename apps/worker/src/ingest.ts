import { Router, type Router as ExpressRouter } from "express";
import { spawn, type ChildProcess } from "node:child_process";

type State = "listening" | "live" | "stopped";
interface Relay { proc: ChildProcess; state: State; startedAt: number; liveAt?: number; destinations: number }

const relays = new Map<string, Relay>();
const ID = /^[a-zA-Z0-9_-]{1,100}$/;
const KEY = /^[A-Za-z0-9_-]{10,200}$/;
const MAX_DESTINATIONS = 5;

export const ingestRouter: ExpressRouter = Router();

function port(): number {
  const p = Number(process.env.INGEST_RTMP_PORT || 1935);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : 1935;
}

function destinationUrl(key: string) { return `rtmps://a.rtmps.youtube.com:443/live2/${key}`; }

function statusOf(userId: string) {
  const r = relays.get(userId);
  if (!r) return { status: "stopped" as State, uptime: 0, destinations: 0 };
  return {
    status: r.state,
    uptime: r.liveAt ? Math.floor((Date.now() - r.liveAt) / 1000) : 0,
    destinations: r.destinations,
  };
}

ingestRouter.post("/ingest/start", (req, res) => {
  const { userId, ingestKey, youtubeStreamKey, destinations } = req.body || {};
  if (typeof userId !== "string" || !ID.test(userId)) { res.status(400).json({ error: "Invalid user" }); return; }
  if (typeof ingestKey !== "string" || !KEY.test(ingestKey)) { res.status(400).json({ error: "Invalid ingest key" }); return; }
  const keys: unknown[] = Array.isArray(destinations) ? destinations : [];
  if (youtubeStreamKey !== undefined) keys.unshift(youtubeStreamKey);
  const valid = [...new Set(keys)].filter((k): k is string => typeof k === "string" && KEY.test(k));
  if (valid.length === 0 || valid.length !== new Set(keys).size || valid.length > MAX_DESTINATIONS) {
    res.status(400).json({ error: "Invalid destinations" }); return;
  }
  if (relays.has(userId)) { res.status(409).json({ error: "Relay already active" }); return; }
  if ([...relays.values()].length > 0) { res.status(409).json({ error: "Ingest listener port is busy" }); return; }

  const input = `rtmp://0.0.0.0:${port()}/live/${ingestKey}`;
  const args = ["-nostdin", "-hide_banner", "-loglevel", "info", "-listen", "1", "-i", input];
  if (valid.length === 1) args.push("-c", "copy", "-f", "flv", destinationUrl(valid[0]!));
  else args.push("-map", "0", "-c", "copy", "-f", "tee", valid.map(k => `[f=flv:onfail=ignore]${destinationUrl(k)}`).join("|"));

  const proc = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
  const relay: Relay = { proc, state: "listening", startedAt: Date.now(), destinations: valid.length };
  relays.set(userId, relay);
  // Never log output: it can contain secret stream keys. Only detect that input connected.
  proc.stderr?.on("data", (d: Buffer) => {
    if (relay.state === "listening" && /Input #0/.test(d.toString())) { relay.state = "live"; relay.liveAt = Date.now(); }
  });
  const cleanup = () => { if (relays.get(userId) === relay) relays.delete(userId); relay.state = "stopped"; };
  proc.on("exit", cleanup);
  proc.on("error", cleanup);
  res.status(202).json({ ...statusOf(userId) });
});

ingestRouter.post("/ingest/stop", async (req, res) => {
  const userId = req.body?.userId;
  if (typeof userId !== "string" || !ID.test(userId)) { res.status(400).json({ error: "Invalid user" }); return; }
  const relay = relays.get(userId);
  if (relay) {
    await new Promise<void>(resolve => {
      const t = setTimeout(() => { relay.proc.kill("SIGKILL"); resolve(); }, 5000);
      relay.proc.once("exit", () => { clearTimeout(t); resolve(); });
      relay.proc.kill("SIGTERM");
    });
    relays.delete(userId);
  }
  res.json({ status: "stopped", uptime: 0, destinations: 0 });
});

// GET for direct callers; POST because the web worker-client only issues POST requests.
const statusHandler = (req: any, res: any) => {
  const userId = req.body?.userId ?? req.query?.userId;
  if (typeof userId !== "string" || !ID.test(userId)) { res.status(400).json({ error: "Invalid user" }); return; }
  res.json(statusOf(userId));
};
ingestRouter.get("/ingest/status", statusHandler);
ingestRouter.post("/ingest/status", statusHandler);
