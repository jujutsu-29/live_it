import type {
  PlacementQuotaChecker,
  PlacementRequest,
  PlacementResult,
} from "./types.js";
import type { WorkerRegistry } from "./registry.js";

export interface PlacementEngineOptions {
  /** Optional quota checker aligned with Issue #23 (user & global stream limits). */
  checkQuota?: PlacementQuotaChecker;
  defaultLeaseTtlMs?: number;
}

export class PlacementEngine {
  private readonly registry: WorkerRegistry;
  private readonly checkQuota?: PlacementQuotaChecker;
  private readonly defaultLeaseTtlMs?: number;

  constructor(registry: WorkerRegistry, options: PlacementEngineOptions = {}) {
    this.registry = registry;
    this.checkQuota = options.checkQuota;
    this.defaultLeaseTtlMs = options.defaultLeaseTtlMs;
  }

  public async placeBroadcast(req: PlacementRequest): Promise<PlacementResult> {
    const outputKey = req.outputKey?.trim();
    const broadcastId = req.broadcastId?.trim();
    const userId = req.userId?.trim();

    if (!outputKey || !broadcastId || !userId) {
      this.registry.recordPlacementFailure();
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "outputKey, broadcastId, and userId are required for placement",
      };
    }

    const pendingKey = `${outputKey}:${broadcastId}`;
    if (req.enqueuedAt !== undefined) {
      this.registry.recordPendingJob(pendingKey, req.enqueuedAt);
    }

    try {
      if (this.checkQuota) {
        const quota = await this.checkQuota(userId);
        if (!quota.ok) {
          this.registry.recordPlacementFailure();
          return {
            ok: false,
            code: "QUOTA_EXCEEDED",
            quotaCode: quota.code,
            error: quota.error,
          };
        }
      }

      const candidates = this.registry.getEligibleWorkers({
        preferredRegion: req.preferredRegion,
        minCpuFreePct: req.minCpuFreePct,
        minMemoryFreeMb: req.minMemoryFreeMb,
        excludeWorkerIds: req.excludeWorkerIds,
      });

      if (candidates.length === 0) {
        this.registry.recordPlacementFailure();
        return {
          ok: false,
          code: "NO_ELIGIBLE_WORKERS",
          error:
            "No healthy active streaming workers with available capacity are currently available",
        };
      }

      for (const candidate of candidates) {
        const claim = this.registry.claimBroadcastLease({
          outputKey,
          broadcastId,
          userId,
          workerId: candidate.workerId,
          leaseTtlMs: req.leaseTtlMs ?? this.defaultLeaseTtlMs,
        });

        if (claim.ok) {
          this.registry.clearPendingJob(pendingKey);
          return {
            ok: true,
            workerId: candidate.workerId,
            baseUrl: candidate.baseUrl,
            lease: claim.lease,
            score: candidate.score,
            takeover: claim.takeover,
          };
        }

        // Output already has an active healthy publisher; never place a duplicate on another worker.
        if (claim.code === "LEASE_HELD") {
          this.registry.recordPlacementFailure();
          this.registry.clearPendingJob(pendingKey);
          return {
            ok: false,
            code: "LEASE_CONFLICT",
            error: claim.error,
            currentLease: claim.currentLease,
          };
        }
      }

      this.registry.recordPlacementFailure();
      return {
        ok: false,
        code: "NO_ELIGIBLE_WORKERS",
        error: "All candidate workers exhausted capacity during placement",
      };
    } catch (err) {
      this.registry.recordPlacementFailure();
      return {
        ok: false,
        code: "NO_ELIGIBLE_WORKERS",
        error: err instanceof Error ? err.message : "Placement failed",
      };
    }
  }

  /**
   * Hands off an active stream from a draining worker to a healthy active worker.
   * Releases the old lease before claiming the new one so active publishers stay strictly <= 1
   * and the new owner receives a strictly higher fencing token.
   */
  public async handoffBroadcast(
    outputKey: string,
    fromWorkerId: string,
    fencingToken: number,
    req: Omit<PlacementRequest, "outputKey" | "excludeWorkerIds">,
  ): Promise<PlacementResult> {
    const candidates = this.registry.getEligibleWorkers({
      preferredRegion: req.preferredRegion,
      minCpuFreePct: req.minCpuFreePct,
      minMemoryFreeMb: req.minMemoryFreeMb,
      excludeWorkerIds: [fromWorkerId],
    });

    if (candidates.length === 0) {
      this.registry.recordPlacementFailure();
      return {
        ok: false,
        code: "NO_ELIGIBLE_WORKERS",
        error: `No healthy target worker available for handoff from ${fromWorkerId}`,
      };
    }

    const released = this.registry.releaseLease(
      outputKey,
      fromWorkerId,
      fencingToken,
    );
    if (!released.ok) {
      this.registry.recordPlacementFailure();
      return {
        ok: false,
        code: "LEASE_CONFLICT",
        error: released.reason ?? "Failed to release lease prior to handoff",
      };
    }

    return this.placeBroadcast({
      ...req,
      outputKey,
      excludeWorkerIds: [fromWorkerId],
    });
  }
}
