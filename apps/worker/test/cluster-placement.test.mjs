#!/usr/bin/env node
/**
 * $0 Reproducible Two-Worker Concurrency, Lease Fencing, Drain & Quota Test Suite (Issue #29).
 * Runs entirely locally without PostgreSQL, AWS, YouTube, or FFmpeg.
 *
 * Prerequisites: build worker (`pnpm --filter worker build`).
 * Run: `node apps/worker/test/cluster-placement.test.mjs`
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distClusterPath = path.resolve(__dirname, "../dist/cluster/index.js");

if (!fs.existsSync(distClusterPath)) {
  console.error(
    `Missing compiled cluster module at ${distClusterPath}. Run "pnpm --filter worker build" first.`,
  );
  process.exit(1);
}

const { WorkerRegistry, PlacementEngine, GracefulDrainController } =
  await import(`file:///${distClusterPath.replace(/\\/g, "/")}`);

/**
 * Tracks simulated active RTMP publishers per outputKey using fencing-token guards.
 * Proves the invariant: active publishers per outputKey is strictly <= 1 at every instant.
 */
class OutputPublisherTracker {
  constructor(registry) {
    this.registry = registry;
    this.activeByOutput = new Map();
    this.maxConcurrentByOutput = new Map();
  }

  startPublishing(outputKey, workerId, fencingToken) {
    if (!this.registry.validateFencingToken(outputKey, workerId, fencingToken)) {
      return false;
    }
    let set = this.activeByOutput.get(outputKey);
    if (!set) {
      set = new Set();
      this.activeByOutput.set(outputKey, set);
    }
    // Prune any previous publishers whose fencing tokens are no longer valid.
    for (const entry of [...set]) {
      const [prevWorker, prevTokenStr] = entry.split("#");
      if (
        !this.registry.validateFencingToken(
          outputKey,
          prevWorker,
          Number(prevTokenStr),
        )
      ) {
        set.delete(entry);
      }
    }
    set.add(`${workerId}#${fencingToken}`);
    const prevMax = this.maxConcurrentByOutput.get(outputKey) ?? 0;
    if (set.size > prevMax) {
      this.maxConcurrentByOutput.set(outputKey, set.size);
    }
    return true;
  }

  stopPublishing(outputKey, workerId, fencingToken) {
    const set = this.activeByOutput.get(outputKey);
    if (!set) return;
    set.delete(`${workerId}#${fencingToken}`);
  }

  activeCount(outputKey) {
    const set = this.activeByOutput.get(outputKey);
    if (!set) return 0;
    let count = 0;
    for (const entry of set) {
      const [w, t] = entry.split("#");
      if (this.registry.validateFencingToken(outputKey, w, Number(t))) {
        count++;
      }
    }
    return count;
  }

  maxConcurrent(outputKey) {
    return this.maxConcurrentByOutput.get(outputKey) ?? 0;
  }
}

let passed = 0;
const totalTests = 5;

async function runTest(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// 1. Simultaneous claims from 2 workers for the same broadcast output (<= 1 active publisher)
await runTest(
  "1. Simultaneous 2-worker claims for same broadcast output guarantee <= 1 active publisher",
  async () => {
    let clock = 1_700_000_000_000;
    const registry = new WorkerRegistry({
      heartbeatTtlMs: 10_000,
      defaultLeaseTtlMs: 10_000,
      now: () => clock,
    });
    const tracker = new OutputPublisherTracker(registry);

    registry.heartbeat({
      workerId: "worker-alpha",
      region: "us-east",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 80, memoryFreeMb: 2048 },
    });
    registry.heartbeat({
      workerId: "worker-beta",
      region: "us-east",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 85, memoryFreeMb: 2048 },
    });

    const outputKey = "yt-rtmp:broadcast-101";

    // Fire simultaneous claims from both workers in the same tick.
    const [claimA, claimB] = await Promise.all([
      Promise.resolve().then(() =>
        registry.claimBroadcastLease({
          outputKey,
          broadcastId: "bc-101",
          userId: "user-1",
          workerId: "worker-alpha",
        }),
      ),
      Promise.resolve().then(() =>
        registry.claimBroadcastLease({
          outputKey,
          broadcastId: "bc-101",
          userId: "user-1",
          workerId: "worker-beta",
        }),
      ),
    ]);

    const winners = [claimA, claimB].filter((c) => c.ok);
    const losers = [claimA, claimB].filter((c) => !c.ok);

    assert.equal(winners.length, 1, "exactly one worker must win the lease");
    assert.equal(losers.length, 1, "second simultaneous claim must be rejected");
    assert.equal(losers[0].code, "LEASE_HELD");
    assert.equal(winners[0].lease.fencingToken, 1);

    const winner = winners[0].lease;
    assert.equal(
      tracker.startPublishing(outputKey, winner.workerId, winner.fencingToken),
      true,
    );
    // Loser attempting to publish with guessed token must be blocked by fencing guard.
    const loserId = winner.workerId === "worker-alpha" ? "worker-beta" : "worker-alpha";
    assert.equal(
      tracker.startPublishing(outputKey, loserId, winner.fencingToken),
      false,
    );

    assert.equal(tracker.activeCount(outputKey), 1);
    assert.equal(tracker.maxConcurrent(outputKey), 1);
  },
);

// 2. Heartbeat expiry / lease loss & takeover by healthy worker without duplicate publishers
await runTest(
  "2. Heartbeat expiry & lease takeover by healthy worker prevents duplicate publishers",
  async () => {
    let clock = 1_700_000_000_000;
    const registry = new WorkerRegistry({
      heartbeatTtlMs: 5_000,
      defaultLeaseTtlMs: 5_000,
      now: () => clock,
    });
    const placement = new PlacementEngine(registry);
    const tracker = new OutputPublisherTracker(registry);

    registry.heartbeat({
      workerId: "worker-1",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 90, memoryFreeMb: 4096 },
    });
    registry.heartbeat({
      workerId: "worker-2",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 70, memoryFreeMb: 2048 },
    });

    const outputKey = "yt-rtmp:broadcast-202";
    const first = await placement.placeBroadcast({
      outputKey,
      broadcastId: "bc-202",
      userId: "user-2",
    });

    assert.equal(first.ok, true);
    assert.equal(first.workerId, "worker-1", "higher-headroom worker-1 should be placed first");
    assert.equal(first.lease.fencingToken, 1);
    assert.equal(tracker.startPublishing(outputKey, "worker-1", 1), true);

    // Advance clock 6s: worker-2 keeps heartbeating, worker-1 silently stalls/partitions.
    clock += 6_000;
    registry.heartbeat({
      workerId: "worker-2",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 75, memoryFreeMb: 2048 },
    });

    const metricsBeforeTakeover = registry.getMetrics();
    assert.equal(metricsBeforeTakeover.staleWorkers, 1, "worker-1 must be marked stale");
    assert.equal(metricsBeforeTakeover.activeWorkers, 1, "only worker-2 is active");

    // Takeover placement routes to healthy worker-2 with strictly higher fencing token.
    const takeover = await placement.placeBroadcast({
      outputKey,
      broadcastId: "bc-202",
      userId: "user-2",
    });

    assert.equal(takeover.ok, true);
    assert.equal(takeover.workerId, "worker-2");
    assert.equal(takeover.takeover, true);
    assert.equal(takeover.lease.fencingToken, 2);
    assert.equal(tracker.startPublishing(outputKey, "worker-2", 2), true);

    // Zombie worker-1 wakes up with stale token=1: renewal and publish MUST fail.
    const staleRenew = registry.renewLease(outputKey, "worker-1", 1);
    assert.equal(staleRenew.ok, false);
    assert.equal(staleRenew.code, "WORKER_MISMATCH");
    assert.equal(registry.validateFencingToken(outputKey, "worker-1", 1), false);
    assert.equal(tracker.startPublishing(outputKey, "worker-1", 1), false);

    assert.equal(tracker.activeCount(outputKey), 1);
    assert.equal(tracker.maxConcurrent(outputKey), 1);
  },
);

// 3. Graceful draining excludes worker from new placements & hands off in-flight streams cleanly
await runTest(
  "3. Graceful drain excludes draining worker and hands off in-flight stream cleanly",
  async () => {
    let clock = 1_700_000_000_000;
    const registry = new WorkerRegistry({
      heartbeatTtlMs: 10_000,
      defaultLeaseTtlMs: 10_000,
      now: () => clock,
    });
    const placement = new PlacementEngine(registry);
    const tracker = new OutputPublisherTracker(registry);

    registry.heartbeat({
      workerId: "worker-a",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 95, memoryFreeMb: 4096 },
    });
    registry.heartbeat({
      workerId: "worker-b",
      resources: { activeStreams: 0, maxStreams: 2, cpuFreePct: 60, memoryFreeMb: 2048 },
    });

    const localStreamsA = new Set();
    const outputKey = "yt-rtmp:broadcast-303";

    const placed1 = await placement.placeBroadcast({
      outputKey,
      broadcastId: "bc-303",
      userId: "user-3",
    });
    assert.equal(placed1.ok, true);
    assert.equal(placed1.workerId, "worker-a");
    localStreamsA.add(outputKey);
    tracker.startPublishing(outputKey, "worker-a", placed1.lease.fencingToken);

    const drainA = new GracefulDrainController({
      workerId: "worker-a",
      registry,
      placement,
      drainTimeoutMs: 500,
      pollIntervalMs: 20,
      getActiveStreamIds: () => Array.from(localStreamsA),
      stopStream: async (id) => {
        localStreamsA.delete(id);
        tracker.stopPublishing(id, "worker-a", placed1.lease.fencingToken);
      },
    });

    const drainPromise = drainA.startDrain({ handoff: true });

    // While worker-a is draining, any new broadcast MUST land on worker-b.
    const placedNew = await placement.placeBroadcast({
      outputKey: "yt-rtmp:broadcast-304",
      broadcastId: "bc-304",
      userId: "user-4",
    });
    assert.equal(placedNew.ok, true);
    assert.equal(placedNew.workerId, "worker-b", "draining worker-a must be excluded");

    const drainResult = await drainPromise;
    assert.equal(drainResult.state, "drained");
    assert.deepEqual(drainResult.handedOffStreams, [outputKey]);
    assert.equal(drainResult.remainingStreams, 0);

    // Confirm broadcast-303 was handed off to worker-b with fencingToken=2.
    const activeLease = registry.getActiveLease(outputKey);
    assert.ok(activeLease);
    assert.equal(activeLease.workerId, "worker-b");
    assert.equal(activeLease.fencingToken, 2);
    assert.equal(tracker.startPublishing(outputKey, "worker-b", 2), true);
    assert.equal(tracker.maxConcurrent(outputKey), 1);
  },
);

// 4. Forced shutdown + draining exclusion + Issue #23 quota limit enforcement
await runTest(
  "4. Forced shutdown, draining exclusion, and #23 quota limit enforcement",
  async () => {
    let clock = 1_700_000_000_000;
    const registry = new WorkerRegistry({
      heartbeatTtlMs: 10_000,
      defaultLeaseTtlMs: 10_000,
      now: () => clock,
    });

    // Simulate Issue #23 quota policy: max 1 concurrent stream per user, max 2 global.
    const activeByUser = new Map();
    let activeGlobal = 0;
    const MAX_PER_USER = 1;
    const MAX_GLOBAL = 2;

    const placement = new PlacementEngine(registry, {
      checkQuota: async (userId) => {
        const userCount = activeByUser.get(userId) ?? 0;
        if (userCount >= MAX_PER_USER) {
          return {
            ok: false,
            code: "USER_CONCURRENT_STREAM_LIMIT",
            error: "You already have a live broadcast running.",
          };
        }
        if (activeGlobal >= MAX_GLOBAL) {
          return {
            ok: false,
            code: "GLOBAL_CONCURRENT_STREAM_LIMIT",
            error: "All beta broadcast channels are currently in use.",
          };
        }
        return { ok: true };
      },
    });

    registry.heartbeat({
      workerId: "worker-x",
      resources: { activeStreams: 0, maxStreams: 3, cpuFreePct: 80, memoryFreeMb: 2048 },
    });
    registry.heartbeat({
      workerId: "worker-y",
      resources: { activeStreams: 0, maxStreams: 3, cpuFreePct: 75, memoryFreeMb: 2048 },
    });

    const localStreamsX = new Set();

    // User A starts first stream -> succeeds.
    const p1 = await placement.placeBroadcast({
      outputKey: "yt-rtmp:uA-1",
      broadcastId: "bc-a1",
      userId: "user-A",
    });
    assert.equal(p1.ok, true);
    assert.equal(p1.workerId, "worker-x");
    localStreamsX.add("yt-rtmp:uA-1");
    activeByUser.set("user-A", 1);
    activeGlobal += 1;

    // User A attempts second concurrent stream -> blocked by #23 USER_CONCURRENT_STREAM_LIMIT.
    const p2 = await placement.placeBroadcast({
      outputKey: "yt-rtmp:uA-2",
      broadcastId: "bc-a2",
      userId: "user-A",
    });
    assert.equal(p2.ok, false);
    assert.equal(p2.code, "QUOTA_EXCEEDED");
    assert.equal(p2.quotaCode, "USER_CONCURRENT_STREAM_LIMIT");

    // Forced shutdown on worker-x immediately stops streams and revokes leases.
    const drainX = new GracefulDrainController({
      workerId: "worker-x",
      registry,
      getActiveStreamIds: () => Array.from(localStreamsX),
      stopStream: async (id) => {
        localStreamsX.delete(id);
      },
    });
    const forced = await drainX.forceShutdown();
    assert.equal(forced.state, "forced_exit");
    assert.deepEqual(forced.forcedStoppedStreams, ["yt-rtmp:uA-1"]);
    assert.equal(registry.getActiveLease("yt-rtmp:uA-1"), null);

    // Mark worker-y draining too -> placement must fail with NO_ELIGIBLE_WORKERS.
    registry.markDraining("worker-y");
    const p3 = await placement.placeBroadcast({
      outputKey: "yt-rtmp:uB-1",
      broadcastId: "bc-b1",
      userId: "user-B",
      enqueuedAt: clock - 1_500,
    });
    assert.equal(p3.ok, false);
    assert.equal(p3.code, "NO_ELIGIBLE_WORKERS");

    const metrics = registry.getMetrics();
    assert.equal(metrics.activeWorkers, 0);
    assert.equal(metrics.drainingWorkers, 1);
    assert.equal(metrics.availableCapacity, 0);
    assert.equal(metrics.failedPlacements, 2);
    assert.equal(metrics.backlogAgeMs, 1_500);
  },
);

// 5. Observability metrics reflect capacity, draining, stale workers, and backlog age
await runTest(
  "5. Observability metrics accurately report capacity, worker states, and backlogAgeMs",
  async () => {
    let clock = 1_700_000_000_000;
    const registry = new WorkerRegistry({
      heartbeatTtlMs: 5_000,
      defaultLeaseTtlMs: 10_000,
      now: () => clock,
    });

    registry.heartbeat({
      workerId: "w-active",
      resources: { activeStreams: 1, maxStreams: 4, cpuFreePct: 70, memoryFreeMb: 2048 },
    });
    registry.heartbeat({
      workerId: "w-draining",
      status: "draining",
      resources: { activeStreams: 2, maxStreams: 4, cpuFreePct: 50, memoryFreeMb: 1024 },
    });
    registry.heartbeat({
      workerId: "w-stale",
      heartbeatAt: clock - 8_000,
      resources: { activeStreams: 0, maxStreams: 4, cpuFreePct: 90, memoryFreeMb: 4096 },
    });

    registry.recordPendingJob("job-backlog-1", clock - 2_400);

    const metrics = registry.getMetrics();
    assert.equal(metrics.activeWorkers, 1);
    assert.equal(metrics.drainingWorkers, 1);
    assert.equal(metrics.staleWorkers, 1);
    assert.equal(metrics.totalWorkers, 3);
    assert.equal(metrics.availableCapacity, 3, "only active worker's free slots (4 - 1 = 3)");
    assert.equal(metrics.totalCapacity, 8, "active (4) + draining (4)");
    assert.equal(metrics.usedCapacity, 3, "active (1) + draining (2)");
    assert.equal(metrics.backlogAgeMs, 2_400);
  },
);

if (process.exitCode && process.exitCode !== 0) {
  console.error(`\nCluster placement suite failed (${passed}/${totalTests} passed).`);
  process.exit(process.exitCode);
} else {
  console.log(`\nAll ${passed}/${totalTests} cluster placement & concurrency tests passed ($0 local run).`);
}
