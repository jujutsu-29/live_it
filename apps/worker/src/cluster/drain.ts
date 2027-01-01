import type { BroadcastLease, DrainResult, DrainState } from "./types.js";
import type { WorkerRegistry } from "./registry.js";
import type { PlacementEngine } from "./placement.js";

export interface DrainControllerOptions {
  workerId: string;
  registry: WorkerRegistry;
  placement?: PlacementEngine;
  /** Maximum time (ms) to wait for in-flight streams to finish before forcing stop. Default: 30_000. */
  drainTimeoutMs?: number;
  /** Poll interval (ms) while waiting for in-flight streams to complete. Default: 250. */
  pollIntervalMs?: number;
  /** Returns currently running stream/output IDs on this worker. */
  getActiveStreamIds: () => string[];
  /** Stops a single local stream cleanly (e.g., via stopStreamJob / StreamWatchdog.stop). */
  stopStream: (streamId: string) => Promise<void>;
  /** Optional hook to hand off a stream's lease to another healthy worker. Returns true if handed off. */
  onHandoff?: (lease: BroadcastLease) => Promise<boolean>;
  /** Optional hook called when drain completes. */
  onDrained?: (result: DrainResult) => void | Promise<void>;
}

export interface StartDrainOptions {
  /** Attempt to hand off active leases to healthy workers before waiting/stopping. Default: true. */
  handoff?: boolean;
  /** Override default drain timeout in ms. */
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class GracefulDrainController {
  public readonly workerId: string;

  private readonly registry: WorkerRegistry;
  private readonly placement?: PlacementEngine;
  private readonly drainTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly getActiveStreamIds: () => string[];
  private readonly stopStream: (streamId: string) => Promise<void>;
  private readonly onHandoff?: (lease: BroadcastLease) => Promise<boolean>;
  private readonly onDrained?: (result: DrainResult) => void | Promise<void>;

  private currentState: DrainState = "running";
  private activeDrainPromise: Promise<DrainResult> | null = null;
  private installedHandlers: Array<{
    signal: NodeJS.Signals;
    handler: () => void;
  }> = [];

  constructor(options: DrainControllerOptions) {
    this.workerId = options.workerId;
    this.registry = options.registry;
    this.placement = options.placement;
    this.drainTimeoutMs = options.drainTimeoutMs ?? 30_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 250;
    this.getActiveStreamIds = options.getActiveStreamIds;
    this.stopStream = options.stopStream;
    this.onHandoff = options.onHandoff;
    this.onDrained = options.onDrained;
  }

  public get state(): DrainState {
    return this.currentState;
  }

  public isAcceptingPlacements(): boolean {
    return this.currentState === "running";
  }

  public startDrain(options: StartDrainOptions = {}): Promise<DrainResult> {
    if (this.activeDrainPromise) {
      return this.activeDrainPromise;
    }

    this.activeDrainPromise = this.executeDrain(options);
    return this.activeDrainPromise;
  }

  private async executeDrain(options: StartDrainOptions): Promise<DrainResult> {
    const startedAt = this.registry.now();
    this.currentState = "draining";
    this.registry.markDraining(this.workerId);

    const handedOffStreams: string[] = [];
    const forcedStoppedStreams: string[] = [];
    const shouldHandoff = options.handoff ?? true;
    const timeoutMs = Math.max(0, options.timeoutMs ?? this.drainTimeoutMs);

    // 1. Optional clean handoff of active leases to healthy peer workers.
    if (shouldHandoff && (this.onHandoff || this.placement)) {
      const leases = this.registry.listWorkerLeases(this.workerId);
      for (const lease of leases) {
        let handedOff = false;
        if (this.onHandoff) {
          handedOff = await this.onHandoff(lease);
        } else if (this.placement) {
          // Stop local publisher first so there is never a duplicate active publisher.
          await this.stopStream(lease.outputKey).catch(() => {});
          const placed = await this.placement.handoffBroadcast(
            lease.outputKey,
            this.workerId,
            lease.fencingToken,
            {
              broadcastId: lease.broadcastId,
              userId: lease.userId,
            },
          );
          handedOff = placed.ok;
        }
        if (handedOff) {
          handedOffStreams.push(lease.outputKey);
        }
      }
    }

    // 2. Allow remaining in-flight streams to finish naturally within the drain timeout.
    const deadline = Date.now() + timeoutMs;
    while (this.getActiveStreamIds().length > 0 && Date.now() < deadline) {
      const remainingMs = Math.max(1, deadline - Date.now());
      await sleep(Math.min(this.pollIntervalMs, remainingMs));
    }

    // 3. Force-stop any streams still running after the timeout expires.
    const remaining = this.getActiveStreamIds();
    if (remaining.length > 0) {
      for (const streamId of remaining) {
        await this.stopStream(streamId).catch(() => {});
        this.registry.releaseLease(streamId, this.workerId);
        forcedStoppedStreams.push(streamId);
      }
      this.currentState = "forced_exit";
    } else {
      this.currentState = "drained";
    }

    this.registry.markOffline(this.workerId, { revokeLeases: true });

    const result: DrainResult = {
      workerId: this.workerId,
      state: this.currentState,
      startedAt,
      completedAt: this.registry.now(),
      remainingStreams: this.getActiveStreamIds().length,
      handedOffStreams,
      forcedStoppedStreams,
    };

    if (this.onDrained) {
      await this.onDrained(result);
    }

    return result;
  }

  /**
   * Immediately terminates all local streams and revokes leases on forced shutdown.
   */
  public async forceShutdown(): Promise<DrainResult> {
    const startedAt = this.registry.now();
    this.currentState = "forced_exit";
    this.registry.markDraining(this.workerId);

    const activeIds = this.getActiveStreamIds();
    const forcedStoppedStreams: string[] = [];

    for (const streamId of activeIds) {
      await this.stopStream(streamId).catch(() => {});
      this.registry.releaseLease(streamId, this.workerId);
      forcedStoppedStreams.push(streamId);
    }

    this.registry.markOffline(this.workerId, { revokeLeases: true });

    const result: DrainResult = {
      workerId: this.workerId,
      state: "forced_exit",
      startedAt,
      completedAt: this.registry.now(),
      remainingStreams: this.getActiveStreamIds().length,
      handedOffStreams: [],
      forcedStoppedStreams,
    };

    if (this.onDrained) {
      await this.onDrained(result);
    }

    return result;
  }

  public installSignalHandlers(
    signals: NodeJS.Signals[] = ["SIGTERM", "SIGINT"],
  ): void {
    for (const signal of signals) {
      const handler = () => {
        void this.startDrain();
      };
      process.once(signal, handler);
      this.installedHandlers.push({ signal, handler });
    }
  }

  public removeSignalHandlers(): void {
    for (const { signal, handler } of this.installedHandlers) {
      process.off(signal, handler);
    }
    this.installedHandlers = [];
  }
}
