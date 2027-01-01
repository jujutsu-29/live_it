export type WorkerStatus = "active" | "draining" | "stale" | "offline";

export interface WorkerResources {
  activeStreams: number;
  maxStreams: number;
  /** Free CPU headroom as a percentage in [0, 100]. */
  cpuFreePct: number;
  /** Available memory headroom in megabytes. */
  memoryFreeMb: number;
  /** Optional total memory in megabytes. */
  memoryTotalMb?: number;
}

export interface WorkerNode {
  workerId: string;
  baseUrl?: string;
  region?: string;
  status: Exclude<WorkerStatus, "stale">;
  resources: WorkerResources;
  heartbeatAt: number;
  registeredAt: number;
  drainingSince: number | null;
  metadata?: Record<string, string>;
}

export interface WorkerHeartbeatInput {
  workerId: string;
  baseUrl?: string;
  region?: string;
  status?: "active" | "draining";
  resources: WorkerResources;
  heartbeatAt?: number;
  metadata?: Record<string, string>;
}

export interface EffectiveWorkerView {
  workerId: string;
  baseUrl?: string;
  region?: string;
  status: WorkerStatus;
  resources: WorkerResources;
  availableSlots: number;
  heartbeatAt: number;
  heartbeatAgeMs: number;
  drainingSince: number | null;
  score: number;
  metadata?: Record<string, string>;
}

export interface BroadcastLease {
  /** Globally unique key identifying the broadcast output (e.g. RTMP destination/video/broadcast). */
  outputKey: string;
  broadcastId: string;
  userId: string;
  workerId: string;
  /** Strictly monotonically increasing fencing token per outputKey. */
  fencingToken: number;
  acquiredAt: number;
  renewedAt: number;
  expiresAt: number;
}

export interface LeaseClaimRequest {
  outputKey: string;
  broadcastId: string;
  userId: string;
  workerId: string;
  leaseTtlMs?: number;
  now?: number;
}

export type LeaseClaimResult =
  | {
      ok: true;
      lease: BroadcastLease;
      takeover: boolean;
      previousWorkerId?: string;
    }
  | {
      ok: false;
      code:
        | "LEASE_HELD"
        | "WORKER_INELIGIBLE"
        | "CAPACITY_EXHAUSTED"
        | "INVALID_INPUT";
      error: string;
      currentLease?: BroadcastLease;
    };

export type LeaseRenewResult =
  | { ok: true; lease: BroadcastLease }
  | {
      ok: false;
      code:
        | "LEASE_NOT_FOUND"
        | "FENCING_TOKEN_MISMATCH"
        | "LEASE_EXPIRED"
        | "WORKER_MISMATCH"
        | "WORKER_INELIGIBLE";
      error: string;
    };

export interface LeaseReleaseResult {
  ok: boolean;
  released: boolean;
  reason?: string;
}

export interface PlacementFilterOptions {
  preferredRegion?: string;
  minCpuFreePct?: number;
  minMemoryFreeMb?: number;
  excludeWorkerIds?: string[];
}

export interface PlacementRequest extends PlacementFilterOptions {
  outputKey: string;
  broadcastId: string;
  userId: string;
  enqueuedAt?: number;
  leaseTtlMs?: number;
}

export type QuotaDecision =
  | { ok: true }
  | { ok: false; code: string; error: string };

export type PlacementQuotaChecker = (
  userId: string,
) => QuotaDecision | Promise<QuotaDecision>;

export type PlacementResult =
  | {
      ok: true;
      workerId: string;
      baseUrl?: string;
      lease: BroadcastLease;
      score: number;
      takeover: boolean;
    }
  | {
      ok: false;
      code:
        | "NO_ELIGIBLE_WORKERS"
        | "LEASE_CONFLICT"
        | "QUOTA_EXCEEDED"
        | "INVALID_INPUT";
      error: string;
      quotaCode?: string;
      currentLease?: BroadcastLease;
    };

export interface ClusterMetrics {
  backlogAgeMs: number;
  availableCapacity: number;
  totalCapacity: number;
  usedCapacity: number;
  activeWorkers: number;
  drainingWorkers: number;
  staleWorkers: number;
  totalWorkers: number;
  activeLeases: number;
  failedPlacements: number;
  timestamp: string;
}

export type DrainState = "running" | "draining" | "drained" | "forced_exit";

export interface DrainResult {
  workerId: string;
  state: DrainState;
  startedAt: number;
  completedAt: number;
  remainingStreams: number;
  handedOffStreams: string[];
  forcedStoppedStreams: string[];
}
