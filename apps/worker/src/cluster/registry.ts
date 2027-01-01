import type {
  BroadcastLease,
  ClusterMetrics,
  EffectiveWorkerView,
  LeaseClaimRequest,
  LeaseClaimResult,
  LeaseReleaseResult,
  LeaseRenewResult,
  PlacementFilterOptions,
  WorkerHeartbeatInput,
  WorkerNode,
  WorkerResources,
  WorkerStatus,
} from "./types.js";

export interface WorkerRegistryOptions {
  /** Heartbeat freshness TTL in ms; workers older than this are treated as stale. Default: 15_000. */
  heartbeatTtlMs?: number;
  /** Default lease TTL in ms for broadcast output ownership. Default: 15_000. */
  defaultLeaseTtlMs?: number;
  /** Minimum CPU free % required for placement eligibility. Default: 10. */
  minCpuFreePct?: number;
  /** Minimum free memory (MB) required for placement eligibility. Default: 128. */
  minMemoryFreeMb?: number;
  /** Injectable clock for deterministic testing. Default: Date.now. */
  now?: () => number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function sanitizeResources(resources: WorkerResources): WorkerResources {
  const maxStreams = Math.max(1, Math.floor(Number(resources.maxStreams) || 1));
  const activeStreams = Math.max(0, Math.floor(Number(resources.activeStreams) || 0));
  const cpuFreePct = clamp(Number(resources.cpuFreePct), 0, 100);
  const memoryFreeMb = Math.max(0, Math.round(Number(resources.memoryFreeMb) || 0));
  const memoryTotalMb =
    resources.memoryTotalMb !== undefined
      ? Math.max(memoryFreeMb, Math.round(Number(resources.memoryTotalMb) || 0))
      : undefined;

  return {
    activeStreams,
    maxStreams,
    cpuFreePct,
    memoryFreeMb,
    ...(memoryTotalMb !== undefined ? { memoryTotalMb } : {}),
  };
}

export class WorkerRegistry {
  public readonly heartbeatTtlMs: number;
  public readonly defaultLeaseTtlMs: number;
  public readonly minCpuFreePct: number;
  public readonly minMemoryFreeMb: number;

  private readonly nowFn: () => number;
  private readonly workers = new Map<string, WorkerNode>();
  private readonly leases = new Map<string, BroadcastLease>();
  private readonly fencingCounters = new Map<string, number>();
  private readonly pendingJobs = new Map<string, number>();
  private failedPlacementCount = 0;

  constructor(options: WorkerRegistryOptions = {}) {
    this.heartbeatTtlMs = options.heartbeatTtlMs ?? 15_000;
    this.defaultLeaseTtlMs = options.defaultLeaseTtlMs ?? 15_000;
    this.minCpuFreePct = options.minCpuFreePct ?? 10;
    this.minMemoryFreeMb = options.minMemoryFreeMb ?? 128;
    this.nowFn = options.now ?? (() => Date.now());
  }

  public now(): number {
    return this.nowFn();
  }

  public heartbeat(input: WorkerHeartbeatInput): EffectiveWorkerView {
    const workerId = input.workerId.trim();
    if (!workerId) {
      throw new Error("workerId is required");
    }

    const ts = input.heartbeatAt ?? this.now();
    const existing = this.workers.get(workerId);
    const resources = sanitizeResources(input.resources);

    let nextStatus: Exclude<WorkerStatus, "stale"> = input.status ?? "active";
    // Preserve draining state once initiated unless explicitly reactivated via reactivateWorker().
    if (existing?.status === "draining" && input.status !== "active") {
      nextStatus = "draining";
    }
    if (existing?.status === "draining" && input.status === undefined) {
      nextStatus = "draining";
    }

    const node: WorkerNode = {
      workerId,
      baseUrl: input.baseUrl ?? existing?.baseUrl,
      region: input.region ?? existing?.region,
      status: nextStatus,
      resources,
      heartbeatAt: ts,
      registeredAt: existing?.registeredAt ?? ts,
      drainingSince:
        nextStatus === "draining"
          ? existing?.drainingSince ?? ts
          : null,
      metadata: input.metadata ?? existing?.metadata,
    };

    this.workers.set(workerId, node);
    return this.toView(node, this.now());
  }

  public markDraining(workerId: string): EffectiveWorkerView | null {
    const node = this.workers.get(workerId);
    if (!node) return null;
    const ts = this.now();
    node.status = "draining";
    node.drainingSince = node.drainingSince ?? ts;
    return this.toView(node, ts);
  }

  public reactivateWorker(workerId: string): EffectiveWorkerView | null {
    const node = this.workers.get(workerId);
    if (!node) return null;
    const ts = this.now();
    node.status = "active";
    node.drainingSince = null;
    node.heartbeatAt = ts;
    return this.toView(node, ts);
  }

  public markOffline(
    workerId: string,
    options: { revokeLeases?: boolean } = {},
  ): boolean {
    const node = this.workers.get(workerId);
    if (!node) return false;
    node.status = "offline";
    if (options.revokeLeases !== false) {
      for (const [outputKey, lease] of this.leases.entries()) {
        if (lease.workerId === workerId) {
          this.leases.delete(outputKey);
        }
      }
      node.resources.activeStreams = 0;
    }
    return true;
  }

  public removeWorker(workerId: string): boolean {
    this.markOffline(workerId, { revokeLeases: true });
    return this.workers.delete(workerId);
  }

  public getWorker(workerId: string): EffectiveWorkerView | null {
    const node = this.workers.get(workerId);
    if (!node) return null;
    return this.toView(node, this.now());
  }

  public listWorkers(): EffectiveWorkerView[] {
    const ts = this.now();
    return Array.from(this.workers.values())
      .map((node) => this.toView(node, ts))
      .sort((a, b) => a.workerId.localeCompare(b.workerId));
  }

  public getEffectiveStatus(node: WorkerNode, ts = this.now()): WorkerStatus {
    if (node.status === "offline") return "offline";
    if (ts - node.heartbeatAt > this.heartbeatTtlMs) return "stale";
    return node.status;
  }

  public computeScore(
    node: WorkerNode,
    ts = this.now(),
    filter: PlacementFilterOptions = {},
  ): number {
    const status = this.getEffectiveStatus(node, ts);
    if (status !== "active") return -1;

    const minCpu = filter.minCpuFreePct ?? this.minCpuFreePct;
    const minMem = filter.minMemoryFreeMb ?? this.minMemoryFreeMb;
    const availableSlots = node.resources.maxStreams - node.resources.activeStreams;

    if (availableSlots <= 0) return -1;
    if (node.resources.cpuFreePct < minCpu) return -1;
    if (node.resources.memoryFreeMb < minMem) return -1;

    const slotRatio = availableSlots / node.resources.maxStreams;
    const cpuRatio = node.resources.cpuFreePct / 100;
    const memRatio = Math.min(node.resources.memoryFreeMb, 4096) / 4096;
    const regionBonus =
      filter.preferredRegion && node.region === filter.preferredRegion ? 0.15 : 0;

    const raw = slotRatio * 0.5 + cpuRatio * 0.3 + memRatio * 0.2 + regionBonus;
    return Math.round(raw * 10_000) / 10_000;
  }

  public getEligibleWorkers(
    filter: PlacementFilterOptions = {},
  ): EffectiveWorkerView[] {
    const ts = this.now();
    const excluded = new Set(filter.excludeWorkerIds ?? []);
    const candidates: EffectiveWorkerView[] = [];

    for (const node of this.workers.values()) {
      if (excluded.has(node.workerId)) continue;
      const view = this.toView(node, ts, filter);
      if (view.status === "active" && view.score >= 0) {
        candidates.push(view);
      }
    }

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.availableSlots !== a.availableSlots) {
        return b.availableSlots - a.availableSlots;
      }
      return a.workerId.localeCompare(b.workerId);
    });

    return candidates;
  }

  /**
   * Atomically claims an exclusive output lease with a strictly increasing fencing token.
   * Guarantees at most one active publisher per outputKey even under simultaneous claims,
   * stale worker lease loss, or forced shutdown.
   */
  public claimBroadcastLease(req: LeaseClaimRequest): LeaseClaimResult {
    const outputKey = req.outputKey?.trim();
    const broadcastId = req.broadcastId?.trim();
    const userId = req.userId?.trim();
    const workerId = req.workerId?.trim();

    if (!outputKey || !broadcastId || !userId || !workerId) {
      return {
        ok: false,
        code: "INVALID_INPUT",
        error: "outputKey, broadcastId, userId, and workerId are required",
      };
    }

    const ts = req.now ?? this.now();
    const node = this.workers.get(workerId);
    if (!node) {
      return {
        ok: false,
        code: "WORKER_INELIGIBLE",
        error: `Worker ${workerId} is not registered`,
      };
    }

    const effectiveStatus = this.getEffectiveStatus(node, ts);
    if (effectiveStatus !== "active") {
      return {
        ok: false,
        code: "WORKER_INELIGIBLE",
        error: `Worker ${workerId} is ${effectiveStatus} and cannot accept new leases`,
      };
    }

    const existing = this.leases.get(outputKey);
    let takeover = false;
    let previousWorkerId: string | undefined;

    if (existing) {
      const holderNode = this.workers.get(existing.workerId);
      const holderStatus = holderNode
        ? this.getEffectiveStatus(holderNode, ts)
        : "offline";
      const leaseExpired = existing.expiresAt <= ts;
      const holderDead = holderStatus === "stale" || holderStatus === "offline";

      if (!leaseExpired && !holderDead) {
        return {
          ok: false,
          code: "LEASE_HELD",
          error: `Output ${outputKey} already has an active lease held by ${existing.workerId} (token=${existing.fencingToken})`,
          currentLease: { ...existing },
        };
      }

      // Expired lease or dead holder: clean takeover with strictly higher fencing token.
      takeover = true;
      previousWorkerId = existing.workerId;
      if (holderNode && holderNode.resources.activeStreams > 0) {
        holderNode.resources.activeStreams -= 1;
      }
      this.leases.delete(outputKey);
    }

    if (node.resources.activeStreams >= node.resources.maxStreams) {
      return {
        ok: false,
        code: "CAPACITY_EXHAUSTED",
        error: `Worker ${workerId} has no available stream slots (${node.resources.activeStreams}/${node.resources.maxStreams})`,
      };
    }

    const nextToken = (this.fencingCounters.get(outputKey) ?? 0) + 1;
    this.fencingCounters.set(outputKey, nextToken);

    const ttlMs = Math.max(1_000, req.leaseTtlMs ?? this.defaultLeaseTtlMs);
    const lease: BroadcastLease = {
      outputKey,
      broadcastId,
      userId,
      workerId,
      fencingToken: nextToken,
      acquiredAt: ts,
      renewedAt: ts,
      expiresAt: ts + ttlMs,
    };

    this.leases.set(outputKey, lease);
    node.resources.activeStreams += 1;

    return {
      ok: true,
      lease: { ...lease },
      takeover,
      ...(previousWorkerId ? { previousWorkerId } : {}),
    };
  }

  public renewLease(
    outputKey: string,
    workerId: string,
    fencingToken: number,
    leaseTtlMs?: number,
  ): LeaseRenewResult {
    const ts = this.now();
    const existing = this.leases.get(outputKey);
    if (!existing) {
      return {
        ok: false,
        code: "LEASE_NOT_FOUND",
        error: `No active lease found for output ${outputKey}`,
      };
    }

    if (existing.workerId !== workerId) {
      return {
        ok: false,
        code: "WORKER_MISMATCH",
        error: `Lease for ${outputKey} is owned by ${existing.workerId}, not ${workerId}`,
      };
    }

    if (existing.fencingToken !== fencingToken) {
      return {
        ok: false,
        code: "FENCING_TOKEN_MISMATCH",
        error: `Stale fencing token ${fencingToken} for ${outputKey} (current=${existing.fencingToken})`,
      };
    }

    if (existing.expiresAt <= ts) {
      return {
        ok: false,
        code: "LEASE_EXPIRED",
        error: `Lease for ${outputKey} expired at ${existing.expiresAt}`,
      };
    }

    const node = this.workers.get(workerId);
    const status = node ? this.getEffectiveStatus(node, ts) : "offline";
    // Draining workers are permitted to renew existing in-flight leases until finish/handoff.
    if (status !== "active" && status !== "draining") {
      return {
        ok: false,
        code: "WORKER_INELIGIBLE",
        error: `Worker ${workerId} is ${status} and cannot renew lease`,
      };
    }

    const ttlMs = Math.max(1_000, leaseTtlMs ?? this.defaultLeaseTtlMs);
    existing.renewedAt = ts;
    existing.expiresAt = ts + ttlMs;

    return { ok: true, lease: { ...existing } };
  }

  /**
   * Publishers check this fencing guard before emitting frames or updating broadcast state.
   * Ensures a zombie worker that lost its lease cannot publish concurrently with a new owner.
   */
  public validateFencingToken(
    outputKey: string,
    workerId: string,
    fencingToken: number,
  ): boolean {
    const ts = this.now();
    const existing = this.leases.get(outputKey);
    if (!existing) return false;
    if (existing.workerId !== workerId) return false;
    if (existing.fencingToken !== fencingToken) return false;
    if (existing.expiresAt <= ts) return false;

    const node = this.workers.get(workerId);
    if (!node) return false;
    const status = this.getEffectiveStatus(node, ts);
    return status === "active" || status === "draining";
  }

  public releaseLease(
    outputKey: string,
    workerId: string,
    fencingToken?: number,
  ): LeaseReleaseResult {
    const existing = this.leases.get(outputKey);
    if (!existing) {
      return { ok: true, released: false, reason: "Lease not found" };
    }

    if (existing.workerId !== workerId) {
      return {
        ok: false,
        released: false,
        reason: `Lease owned by ${existing.workerId}, not ${workerId}`,
      };
    }

    if (fencingToken !== undefined && existing.fencingToken !== fencingToken) {
      return {
        ok: false,
        released: false,
        reason: `Fencing token mismatch (${fencingToken} !== ${existing.fencingToken})`,
      };
    }

    this.leases.delete(outputKey);
    const node = this.workers.get(workerId);
    if (node && node.resources.activeStreams > 0) {
      node.resources.activeStreams -= 1;
    }

    return { ok: true, released: true };
  }

  public getActiveLease(outputKey: string): BroadcastLease | null {
    const ts = this.now();
    const existing = this.leases.get(outputKey);
    if (!existing) return null;
    if (existing.expiresAt <= ts) return null;
    const node = this.workers.get(existing.workerId);
    const status = node ? this.getEffectiveStatus(node, ts) : "offline";
    if (status === "stale" || status === "offline") return null;
    return { ...existing };
  }

  public listActiveLeases(): BroadcastLease[] {
    const ts = this.now();
    const active: BroadcastLease[] = [];
    for (const lease of this.leases.values()) {
      if (lease.expiresAt <= ts) continue;
      const node = this.workers.get(lease.workerId);
      const status = node ? this.getEffectiveStatus(node, ts) : "offline";
      if (status === "active" || status === "draining") {
        active.push({ ...lease });
      }
    }
    return active;
  }

  public listWorkerLeases(workerId: string): BroadcastLease[] {
    return this.listActiveLeases().filter((lease) => lease.workerId === workerId);
  }

  public recordPendingJob(jobId: string, enqueuedAt = this.now()): void {
    if (!this.pendingJobs.has(jobId)) {
      this.pendingJobs.set(jobId, enqueuedAt);
    }
  }

  public clearPendingJob(jobId: string): void {
    this.pendingJobs.delete(jobId);
  }

  public recordPlacementFailure(): void {
    this.failedPlacementCount += 1;
  }

  public getMetrics(): ClusterMetrics {
    const ts = this.now();
    let activeWorkers = 0;
    let drainingWorkers = 0;
    let staleWorkers = 0;
    let availableCapacity = 0;
    let totalCapacity = 0;
    let usedCapacity = 0;

    for (const node of this.workers.values()) {
      const status = this.getEffectiveStatus(node, ts);
      if (status === "active") {
        activeWorkers += 1;
        totalCapacity += node.resources.maxStreams;
        usedCapacity += node.resources.activeStreams;
        availableCapacity += Math.max(
          0,
          node.resources.maxStreams - node.resources.activeStreams,
        );
      } else if (status === "draining") {
        drainingWorkers += 1;
        totalCapacity += node.resources.maxStreams;
        usedCapacity += node.resources.activeStreams;
      } else if (status === "stale") {
        staleWorkers += 1;
      }
    }

    let backlogAgeMs = 0;
    for (const enqueuedAt of this.pendingJobs.values()) {
      const age = Math.max(0, ts - enqueuedAt);
      if (age > backlogAgeMs) backlogAgeMs = age;
    }

    return {
      backlogAgeMs,
      availableCapacity,
      totalCapacity,
      usedCapacity,
      activeWorkers,
      drainingWorkers,
      staleWorkers,
      totalWorkers: this.workers.size,
      activeLeases: this.listActiveLeases().length,
      failedPlacements: this.failedPlacementCount,
      timestamp: new Date(ts).toISOString(),
    };
  }

  private toView(
    node: WorkerNode,
    ts: number,
    filter?: PlacementFilterOptions,
  ): EffectiveWorkerView {
    const status = this.getEffectiveStatus(node, ts);
    const availableSlots =
      status === "active"
        ? Math.max(0, node.resources.maxStreams - node.resources.activeStreams)
        : 0;

    return {
      workerId: node.workerId,
      baseUrl: node.baseUrl,
      region: node.region,
      status,
      resources: { ...node.resources },
      availableSlots,
      heartbeatAt: node.heartbeatAt,
      heartbeatAgeMs: Math.max(0, ts - node.heartbeatAt),
      drainingSince: node.drainingSince,
      score: this.computeScore(node, ts, filter),
      ...(node.metadata ? { metadata: { ...node.metadata } } : {}),
    };
  }
}
