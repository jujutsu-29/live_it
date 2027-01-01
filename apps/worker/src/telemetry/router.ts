import { Router, type NextFunction, type Request, type Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { telemetryHub, type StreamTelemetryHub } from "./hub.js";

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;

function isValidId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function verifyWorkerToken(req: Request, res: Response, next: NextFunction): void {
  const token = process.env.WORKER_TOKEN || "";
  const expected = Buffer.from(`Bearer ${token}`);
  const presented = Buffer.from(req.headers.authorization || "");
  if (
    !token ||
    expected.length !== presented.length ||
    !timingSafeEqual(expected, presented)
  ) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

export function createTelemetryRouter(
  hub: StreamTelemetryHub = telemetryHub,
): Router {
  const router = Router();
  router.use("/telemetry", verifyWorkerToken);

  router.get("/telemetry", (req: Request, res: Response) => {
    const rawUserId = req.query.userId;
    if (rawUserId !== undefined && !isValidId(rawUserId)) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }
    const streams = hub.listSnapshots(rawUserId);
    res.json({ streams });
  });

  router.get("/telemetry/:videoId", (req: Request, res: Response) => {
    const { videoId } = req.params;
    const rawUserId = req.query.userId;
    if (!isValidId(videoId)) {
      res.status(400).json({ error: "Invalid videoId" });
      return;
    }
    if (rawUserId !== undefined && !isValidId(rawUserId)) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }

    const snapshot = hub.getSnapshot(videoId, rawUserId);
    if (!snapshot) {
      res.status(404).json({ error: "Stream telemetry not found" });
      return;
    }
    res.json(snapshot);
  });

  router.get("/telemetry/:videoId/stream", (req: Request, res: Response) => {
    const { videoId } = req.params;
    const rawUserId = req.query.userId;
    if (!isValidId(videoId)) {
      res.status(400).json({ error: "Invalid videoId" });
      return;
    }
    if (rawUserId !== undefined && !isValidId(rawUserId)) {
      res.status(400).json({ error: "Invalid userId" });
      return;
    }

    const initial = hub.getSnapshot(videoId, rawUserId);
    if (rawUserId && !initial) {
      res.status(404).json({ error: "Stream telemetry not found" });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const writeSnapshot = (payload: unknown) => {
      res.write(`event: telemetry\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    if (initial) {
      writeSnapshot(initial);
    }

    const unsubscribe = hub.subscribe(videoId, (snapshot) => {
      if (rawUserId && snapshot.userId !== rawUserId) return;
      writeSnapshot(snapshot);
    });

    const heartbeat = setInterval(() => {
      res.write(": keepalive\n\n");
    }, 15_000);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });

  return router;
}

export const telemetryRouter: Router = createTelemetryRouter();
