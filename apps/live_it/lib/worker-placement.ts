import "server-only"
import { assertStreamStartQuota, type QuotaCheckResult } from "@/lib/quotas"

export type ClusterWorkerStatus = "active" | "draining" | "stale" | "offline"

export interface WorkerResourceReport {
  activeStreams: number
  maxStreams: number
  cpuFreePct: number
  memoryFreeMb: number
  memoryTotalMb?: number
}

export interface WorkerHeartbeatPayload {
  workerId: string
  baseUrl?: string
  region?: string
  status?: "active" | "draining"
  resources: WorkerResourceReport
  heartbeatAt?: number
}

export interface WorkerNodeSnapshot {
  workerId: string
  region?: string
  status: ClusterWorkerStatus
  resources: WorkerResourceReport
  availableSlots: number
  heartbeatAt: number
  heartbeatAgeMs: number
  drainingSince: number | null
  score: number
}

export interface ControlPlaneLease {
  outputKey: string
  broadcastId: string
  userId: string
  workerId: string
  fencingToken: number
  acquiredAt: number
  renewedAt: number
  expiresAt: number
}

export interface ClusterMetricsSnapshot {
  backlogAgeMs: number
  availableCapacity: number
  totalCapacity: number
  usedCapacity: number
  activeWorkers: number
  drainingWorkers: number
  staleWorkers: number
  totalWorkers: number
  activeLeases: number
  failedPlacements: number
  timestamp: string
}

export interface PlaceBroadcastInput {
  outputKey: string
  broadcastId: string
  userId: string
  enqueuedAt?: number
  preferredRegion?: string
  minCpuFreePct?: number
  minMemoryFreeMb?: number
  leaseTtlMs?: number
  excludeWorkerIds?: string[]
}

export type PlaceBroadcastResponse =
  | {
      ok: true
      status: 200
      workerId: string
      baseUrl?: string
      lease: ControlPlaneLease
      score: number
      takeover: boolean
    }
  | {
      ok: false
      status: 400 | 409 | 429 | 503
      code: string
      error: string
    }

interface StoredWorker {
  workerId: string
  baseUrl?: string
  region?: string
  status: "active" | "draining" | "offline"
  resources: WorkerResourceReport
  heartbeatAt: number
  registeredAt: number
  drainingSince: number | null
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const DEFAULT_HEARTBEAT_TTL_MS = parsePositiveInt(
  process.env.WORKER_HEARTBEAT_TTL_MS,
  15_000,
)
const DEFAULT_LEASE_TTL_MS = parsePositiveInt(
  process.env.WORKER_LEASE_TTL_MS,
  15_000,
)
const DEFAULT_MIN_CPU_FREE_PCT = parsePositiveInt(
  process.env.WORKER_MIN_CPU_FREE_PCT,
  10,
)
const DEFAULT_MIN_MEMORY_FREE_MB = parsePositiveInt(
  process.env.WORKER_MIN_MEMORY_FREE_MB,
  128,
)

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

function sanitizeResources(r: WorkerResourceReport): WorkerResourceReport {
  const maxStreams = Math.max(1, Math.floor(Number(r.maxStreams) || 1))
  const activeStreams = Math.max(0, Math.floor(Number(r.activeStreams) || 0))
  const cpuFreePct = clamp(Number(r.cpuFreePct), 0, 100)
  const memoryFreeMb = Math.max(0, Math.round(Number(r.memoryFreeMb) || 0))
  const memoryTotalMb =
    r.memoryTotalMb !== undefined
      ? Math.max(memoryFreeMb, Math.round(Number(r.memoryTotalMb) || 0))
      : undefined

  return {
    activeStreams,
    maxStreams,
    cpuFreePct,
    memoryFreeMb,
    ...(memoryTotalMb !== undefined ? { memoryTotalMb } : {}),
  }
}

export class ControlPlanePlacementCoordinator {
  public readonly heartbeatTtlMs: number
  public readonly defaultLeaseTtlMs: number
  public readonly minCpuFreePct: number
  public readonly minMemoryFreeMb: number

  private readonly nowFn: () => number
  private readonly quotaChecker: (userId: string) => Promise<QuotaCheckResult>
  private readonly workers = new Map<string, StoredWorker>()
  private readonly leases = new Map<string, ControlPlaneLease>()
  private readonly fencingCounters = new Map<string, number>()
  private readonly pendingJobs = new Map<string, number>()
  private failedPlacements = 0

  constructor(options?: {
    heartbeatTtlMs?: number
    defaultLeaseTtlMs?: number
    minCpuFreePct?: number
    minMemoryFreeMb?: number
    now?: () => number
    quotaChecker?: (userId: string) => Promise<QuotaCheckResult>
  }) {
    this.heartbeatTtlMs = options?.heartbeatTtlMs ?? DEFAULT_HEARTBEAT_TTL_MS
    this.defaultLeaseTtlMs = options?.defaultLeaseTtlMs ?? DEFAULT_LEASE_TTL_MS
    this.minCpuFreePct = options?.minCpuFreePct ?? DEFAULT_MIN_CPU_FREE_PCT
    this.minMemoryFreeMb =
      options?.minMemoryFreeMb ?? DEFAULT_MIN_MEMORY_FREE_MB
    this.nowFn = options?.now ?? (() => Date.now())
    this.quotaChecker = options?.quotaChecker ?? assertStreamStartQuota
  }

  public recordHeartbeat(payload: WorkerHeartbeatPayload): WorkerNodeSnapshot {
    const workerId = payload.workerId.trim()
    if (!workerId) {
      throw new Error("workerId is required")
    }
    const ts = payload.heartbeatAt ?? this.nowFn()
    const existing = this.workers.get(workerId)
    const resources = sanitizeResources(payload.resources)

    let nextStatus: "active" | "draining" = payload.status ?? "active"
    if (existing?.status === "draining" && payload.status !== "active") {
      nextStatus = "draining"
    }

    const stored: StoredWorker = {
      workerId,
      baseUrl: payload.baseUrl ?? existing?.baseUrl,
      region: payload.region ?? existing?.region,
      status: nextStatus,
      resources,
      heartbeatAt: ts,
      registeredAt: existing?.registeredAt ?? ts,
      drainingSince:
        nextStatus === "draining" ? existing?.drainingSince ?? ts : null,
    }

    this.workers.set(workerId, stored)
    return this.toSnapshot(stored, this.nowFn())
  }

  public markDraining(workerId: string): WorkerNodeSnapshot | null {
    const stored = this.workers.get(workerId)
    if (!stored) return null
    const ts = this.nowFn()
    stored.status = "draining"
    stored.drainingSince = stored.drainingSince ?? ts
    return this.toSnapshot(stored, ts)
  }

  public markOffline(workerId: string): boolean {
    const stored = this.workers.get(workerId)
    if (!stored) return false
    stored.status = "offline"
    for (const [outputKey, lease] of this.leases.entries()) {
      if (lease.workerId === workerId) {
        this.leases.delete(outputKey)
      }
    }
    stored.resources.activeStreams = 0
    return true
  }

  public listWorkers(): WorkerNodeSnapshot[] {
    const ts = this.nowFn()
    return Array.from(this.workers.values())
      .map((w) => this.toSnapshot(w, ts))
      .sort((a, b) => a.workerId.localeCompare(b.workerId))
  }

  public async placeBroadcast(
    input: PlaceBroadcastInput,
  ): Promise<PlaceBroadcastResponse> {
    const outputKey = input.outputKey?.trim()
    const broadcastId = input.broadcastId?.trim()
    const userId = input.userId?.trim()

    if (!outputKey || !broadcastId || !userId) {
      this.failedPlacements += 1
      return {
        ok: false,
        status: 400,
        code: "INVALID_INPUT",
        error: "outputKey, broadcastId, and userId are required",
      }
    }

    const pendingKey = `${outputKey}:${broadcastId}`
    if (input.enqueuedAt !== undefined && !this.pendingJobs.has(pendingKey)) {
      this.pendingJobs.set(pendingKey, input.enqueuedAt)
    }

    // Enforce Issue #23 user and global concurrency quotas before reserving worker capacity.
    const quota = await this.quotaChecker(userId)
    if (!quota.ok) {
      this.failedPlacements += 1
      this.pendingJobs.delete(pendingKey)
      return {
        ok: false,
        status: 429,
        code: quota.code,
        error: quota.error,
      }
    }

    const ts = this.nowFn()
    const excluded = new Set(input.excludeWorkerIds ?? [])
    const candidates = Array.from(this.workers.values())
      .filter((w) => !excluded.has(w.workerId))
      .map((w) => ({
        stored: w,
        score: this.computeScore(w, ts, input),
      }))
      .filter((c) => c.score >= 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        return a.stored.workerId.localeCompare(b.stored.workerId)
      })

    if (candidates.length === 0) {
      this.failedPlacements += 1
      return {
        ok: false,
        status: 503,
        code: "NO_ELIGIBLE_WORKERS",
        error:
          "No healthy active streaming workers with available capacity are currently available",
      }
    }

    const existing = this.leases.get(outputKey)
    let takeover = false

    if (existing) {
      const holder = this.workers.get(existing.workerId)
      const holderStatus = holder
        ? this.getEffectiveStatus(holder, ts)
        : "offline"
      const expired = existing.expiresAt <= ts
      const holderDead = holderStatus === "stale" || holderStatus === "offline"

      if (!expired && !holderDead) {
        this.failedPlacements += 1
        this.pendingJobs.delete(pendingKey)
        return {
          ok: false,
          status: 409,
          code: "LEASE_CONFLICT",
          error: `Output ${outputKey} is already owned by worker ${existing.workerId}`,
        }
      }

      takeover = true
      if (holder && holder.resources.activeStreams > 0) {
        holder.resources.activeStreams -= 1
      }
      this.leases.delete(outputKey)
    }

    const selected = candidates[0]!
    const nextToken = (this.fencingCounters.get(outputKey) ?? 0) + 1
    this.fencingCounters.set(outputKey, nextToken)

    const ttlMs = Math.max(1_000, input.leaseTtlMs ?? this.defaultLeaseTtlMs)
    const lease: ControlPlaneLease = {
      outputKey,
      broadcastId,
      userId,
      workerId: selected.stored.workerId,
      fencingToken: nextToken,
      acquiredAt: ts,
      renewedAt: ts,
      expiresAt: ts + ttlMs,
    }

    this.leases.set(outputKey, lease)
    selected.stored.resources.activeStreams += 1
    this.pendingJobs.delete(pendingKey)

    return {
      ok: true,
      status: 200,
      workerId: selected.stored.workerId,
      baseUrl: selected.stored.baseUrl,
      lease: { ...lease },
      score: selected.score,
      takeover,
    }
  }

  public renewLease(
    outputKey: string,
    workerId: string,
    fencingToken: number,
    leaseTtlMs?: number,
  ): { ok: true; lease: ControlPlaneLease } | { ok: false; error: string } {
    const ts = this.nowFn()
    const existing = this.leases.get(outputKey)
    if (!existing) return { ok: false, error: "Lease not found" }
    if (existing.workerId !== workerId) {
      return { ok: false, error: "Lease owned by another worker" }
    }
    if (existing.fencingToken !== fencingToken) {
      return { ok: false, error: "Fencing token mismatch" }
    }
    if (existing.expiresAt <= ts) {
      return { ok: false, error: "Lease expired" }
    }

    const ttlMs = Math.max(1_000, leaseTtlMs ?? this.defaultLeaseTtlMs)
    existing.renewedAt = ts
    existing.expiresAt = ts + ttlMs
    return { ok: true, lease: { ...existing } }
  }

  public releaseLease(
    outputKey: string,
    workerId: string,
    fencingToken?: number,
  ): { ok: boolean; released: boolean; error?: string } {
    const existing = this.leases.get(outputKey)
    if (!existing) return { ok: true, released: false }
    if (existing.workerId !== workerId) {
      return { ok: false, released: false, error: "Lease owned by another worker" }
    }
    if (fencingToken !== undefined && existing.fencingToken !== fencingToken) {
      return { ok: false, released: false, error: "Fencing token mismatch" }
    }
    this.leases.delete(outputKey)
    const holder = this.workers.get(workerId)
    if (holder && holder.resources.activeStreams > 0) {
      holder.resources.activeStreams -= 1
    }
    return { ok: true, released: true }
  }

  public getMetrics(): ClusterMetricsSnapshot {
    const ts = this.nowFn()
    let activeWorkers = 0
    let drainingWorkers = 0
    let staleWorkers = 0
    let availableCapacity = 0
    let totalCapacity = 0
    let usedCapacity = 0

    for (const w of this.workers.values()) {
      const status = this.getEffectiveStatus(w, ts)
      if (status === "active") {
        activeWorkers += 1
        totalCapacity += w.resources.maxStreams
        usedCapacity += w.resources.activeStreams
        availableCapacity += Math.max(
          0,
          w.resources.maxStreams - w.resources.activeStreams,
        )
      } else if (status === "draining") {
        drainingWorkers += 1
        totalCapacity += w.resources.maxStreams
        usedCapacity += w.resources.activeStreams
      } else if (status === "stale") {
        staleWorkers += 1
      }
    }

    let backlogAgeMs = 0
    for (const enqueuedAt of this.pendingJobs.values()) {
      const age = Math.max(0, ts - enqueuedAt)
      if (age > backlogAgeMs) backlogAgeMs = age
    }

    let activeLeases = 0
    for (const lease of this.leases.values()) {
      if (lease.expiresAt <= ts) continue
      const holder = this.workers.get(lease.workerId)
      const status = holder ? this.getEffectiveStatus(holder, ts) : "offline"
      if (status === "active" || status === "draining") {
        activeLeases += 1
      }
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
      activeLeases,
      failedPlacements: this.failedPlacements,
      timestamp: new Date(ts).toISOString(),
    }
  }

  private getEffectiveStatus(
    w: StoredWorker,
    ts: number,
  ): ClusterWorkerStatus {
    if (w.status === "offline") return "offline"
    if (ts - w.heartbeatAt > this.heartbeatTtlMs) return "stale"
    return w.status
  }

  private computeScore(
    w: StoredWorker,
    ts: number,
    input?: Pick<
      PlaceBroadcastInput,
      "preferredRegion" | "minCpuFreePct" | "minMemoryFreeMb"
    >,
  ): number {
    if (this.getEffectiveStatus(w, ts) !== "active") return -1
    const availableSlots = w.resources.maxStreams - w.resources.activeStreams
    if (availableSlots <= 0) return -1

    const minCpu = input?.minCpuFreePct ?? this.minCpuFreePct
    const minMem = input?.minMemoryFreeMb ?? this.minMemoryFreeMb
    if (w.resources.cpuFreePct < minCpu) return -1
    if (w.resources.memoryFreeMb < minMem) return -1

    const slotRatio = availableSlots / w.resources.maxStreams
    const cpuRatio = w.resources.cpuFreePct / 100
    const memRatio = Math.min(w.resources.memoryFreeMb, 4096) / 4096
    const regionBonus =
      input?.preferredRegion && w.region === input.preferredRegion ? 0.15 : 0

    return (
      Math.round((slotRatio * 0.5 + cpuRatio * 0.3 + memRatio * 0.2 + regionBonus) * 10_000) /
      10_000
    )
  }

  private toSnapshot(w: StoredWorker, ts: number): WorkerNodeSnapshot {
    const status = this.getEffectiveStatus(w, ts)
    const availableSlots =
      status === "active"
        ? Math.max(0, w.resources.maxStreams - w.resources.activeStreams)
        : 0

    return {
      workerId: w.workerId,
      region: w.region,
      status,
      resources: { ...w.resources },
      availableSlots,
      heartbeatAt: w.heartbeatAt,
      heartbeatAgeMs: Math.max(0, ts - w.heartbeatAt),
      drainingSince: w.drainingSince,
      score: this.computeScore(w, ts),
    }
  }
}

const globalForCluster = globalThis as unknown as {
  __liveitPlacementCoordinator?: ControlPlanePlacementCoordinator
}

export function getPlacementCoordinator(): ControlPlanePlacementCoordinator {
  if (!globalForCluster.__liveitPlacementCoordinator) {
    globalForCluster.__liveitPlacementCoordinator =
      new ControlPlanePlacementCoordinator()
  }
  return globalForCluster.__liveitPlacementCoordinator
}

export function registerWorkerHeartbeat(payload: WorkerHeartbeatPayload) {
  return getPlacementCoordinator().recordHeartbeat(payload)
}

export function markWorkerDraining(workerId: string) {
  return getPlacementCoordinator().markDraining(workerId)
}

export function placeBroadcastWithQuota(input: PlaceBroadcastInput) {
  return getPlacementCoordinator().placeBroadcast(input)
}

export function renewBroadcastLease(
  outputKey: string,
  workerId: string,
  fencingToken: number,
  leaseTtlMs?: number,
) {
  return getPlacementCoordinator().renewLease(
    outputKey,
    workerId,
    fencingToken,
    leaseTtlMs,
  )
}

export function releaseBroadcastLease(
  outputKey: string,
  workerId: string,
  fencingToken?: number,
) {
  return getPlacementCoordinator().releaseLease(
    outputKey,
    workerId,
    fencingToken,
  )
}

export function getClusterMetrics(): ClusterMetricsSnapshot {
  return getPlacementCoordinator().getMetrics()
}

export function listClusterWorkers(): WorkerNodeSnapshot[] {
  return getPlacementCoordinator().listWorkers()
}
