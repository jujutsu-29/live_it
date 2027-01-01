import express from "express";
import os from "node:os";
import type { WorkerResources } from "./types.js";
import { WorkerRegistry } from "./registry.js";
import { PlacementEngine } from "./placement.js";
import { GracefulDrainController } from "./drain.js";

export * from "./types.js";
export { WorkerRegistry, type WorkerRegistryOptions } from "./registry.js";
export { PlacementEngine, type PlacementEngineOptions } from "./placement.js";
export {
  GracefulDrainController,
  type DrainControllerOptions,
  type StartDrainOptions,
} from "./drain.js";

export function collectLocalResources(
  activeStreams: number,
  maxStreams = Number.parseInt(process.env.WORKER_MAX_STREAMS || "4", 10) || 4,
): WorkerResources {
  const cpuCount = Math.max(1, os.cpus().length);
  const load1m = os.loadavg()[0] ?? 0;
  const cpuUsedPct = Math.min(100, Math.max(0, (load1m / cpuCount) * 100));
  const cpuFreePct = Math.round((100 - cpuUsedPct) * 10) / 10;
  const memoryFreeMb = Math.round(os.freemem() / (1024 * 1024));
  const memoryTotalMb = Math.round(os.totalmem() / (1024 * 1024));

  return {
    activeStreams: Math.max(0, activeStreams),
    maxStreams: Math.max(1, maxStreams),
    cpuFreePct,
    memoryFreeMb,
    memoryTotalMb,
  };
}

export interface ClusterRouterOptions {
  workerId: string;
  registry: WorkerRegistry;
  placement?: PlacementEngine;
  drainController: GracefulDrainController;
  getActiveStreamCount: () => number;
  maxStreams?: number;
}

/**
 * Express router exposing worker heartbeat, capacity, lease, and graceful drain endpoints.
 * Mounts behind the worker's Bearer WORKER_TOKEN auth middleware in apps/worker/src/index.ts.
 */
export function createClusterRouter(
  options: ClusterRouterOptions,
): express.Router {
  const router = express.Router();
  const {
    workerId,
    registry,
    drainController,
    getActiveStreamCount,
    maxStreams,
  } = options;

  router.get("/cluster/status", (_req, res) => {
    const resources = collectLocalResources(getActiveStreamCount(), maxStreams);
    const view = registry.heartbeat({
      workerId,
      status: drainController.isAcceptingPlacements() ? "active" : "draining",
      resources,
    });
    res.json({
      worker: view,
      drainState: drainController.state,
      acceptingPlacements: drainController.isAcceptingPlacements(),
      metrics: registry.getMetrics(),
    });
  });

  router.post("/cluster/heartbeat", (req, res) => {
    const body = req.body ?? {};
    const targetWorkerId =
      typeof body.workerId === "string" && body.workerId.trim()
        ? body.workerId.trim()
        : workerId;
    const resources: WorkerResources =
      body.resources && typeof body.resources === "object"
        ? body.resources
        : collectLocalResources(getActiveStreamCount(), maxStreams);

    const view = registry.heartbeat({
      workerId: targetWorkerId,
      baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
      region: typeof body.region === "string" ? body.region : undefined,
      status:
        body.status === "draining"
          ? "draining"
          : drainController.isAcceptingPlacements()
            ? "active"
            : "draining",
      resources,
    });

    res.json({ worker: view, metrics: registry.getMetrics() });
  });

  router.post("/cluster/drain", async (req, res) => {
    const body = req.body ?? {};
    const handoff = body.handoff !== false;
    const timeoutMs =
      typeof body.timeoutMs === "number" && body.timeoutMs >= 0
        ? body.timeoutMs
        : undefined;
    const wait = body.wait === true;

    const drainPromise = drainController.startDrain({ handoff, timeoutMs });
    if (wait) {
      const result = await drainPromise;
      res.json({ status: result.state, result });
      return;
    }

    void drainPromise.catch(() => {});
    res.status(202).json({
      status: "draining",
      workerId,
      acceptingPlacements: false,
    });
  });

  router.post("/cluster/claim", (req, res) => {
    const body = req.body ?? {};
    if (!drainController.isAcceptingPlacements()) {
      res.status(503).json({
        ok: false,
        code: "WORKER_DRAINING",
        error: `Worker ${workerId} is draining and rejecting new placements`,
      });
      return;
    }

    const result = registry.claimBroadcastLease({
      outputKey: String(body.outputKey ?? ""),
      broadcastId: String(body.broadcastId ?? ""),
      userId: String(body.userId ?? ""),
      workerId:
        typeof body.workerId === "string" && body.workerId.trim()
          ? body.workerId.trim()
          : workerId,
      leaseTtlMs:
        typeof body.leaseTtlMs === "number" ? body.leaseTtlMs : undefined,
    });

    res.status(result.ok ? 200 : result.code === "LEASE_HELD" ? 409 : 400).json(result);
  });

  router.post("/cluster/renew", (req, res) => {
    const body = req.body ?? {};
    const result = registry.renewLease(
      String(body.outputKey ?? ""),
      typeof body.workerId === "string" && body.workerId.trim()
        ? body.workerId.trim()
        : workerId,
      Number(body.fencingToken),
      typeof body.leaseTtlMs === "number" ? body.leaseTtlMs : undefined,
    );

    res.status(result.ok ? 200 : 409).json(result);
  });

  router.post("/cluster/release", (req, res) => {
    const body = req.body ?? {};
    const result = registry.releaseLease(
      String(body.outputKey ?? ""),
      typeof body.workerId === "string" && body.workerId.trim()
        ? body.workerId.trim()
        : workerId,
      typeof body.fencingToken === "number" ? body.fencingToken : undefined,
    );

    res.status(result.ok ? 200 : 409).json(result);
  });

  return router;
}
