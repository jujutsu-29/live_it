import { randomUUID } from "node:crypto";
import { FfmpegMetricsParser, sanitizeDiagnostics } from "./parser.js";
import {
  DEFAULT_HEALTH_THRESHOLDS,
  type AlertKind,
  type AlertSeverity,
  type HealthThresholds,
  type StreamAlert,
  type StreamHealthSnapshot,
  type StreamHealthState,
  type StreamMetrics,
} from "./types.js";

type SnapshotListener = (snapshot: StreamHealthSnapshot) => void;

interface StreamRecord {
  videoId: string;
  userId: string;
  state: StreamHealthState;
  metrics: StreamMetrics | null;
  history: StreamMetrics[];
  alerts: StreamAlert[];
  reconnectAttempt: number;
  maxRetries: number;
  lastBackoffMs: number | null;
  lastReason: string | null;
  updatedAt: string;
  parser: FfmpegMetricsParser;
}

export class StreamTelemetryHub {
  private readonly thresholds: HealthThresholds;
  private readonly records = new Map<string, StreamRecord>();
  private readonly listeners = new Map<string, Set<SnapshotListener>>();
  private readonly globalListeners = new Set<SnapshotListener>();

  constructor(thresholds: Partial<HealthThresholds> = {}) {
    this.thresholds = { ...DEFAULT_HEALTH_THRESHOLDS, ...thresholds };
  }

  public registerStream(videoId: string, userId: string, maxRetries = 3): StreamHealthSnapshot {
    const existing = this.records.get(videoId);
    if (existing) {
      existing.userId = userId;
      existing.maxRetries = maxRetries;
      return this.toSnapshot(existing);
    }

    const record: StreamRecord = {
      videoId,
      userId,
      state: "Healthy",
      metrics: null,
      history: [],
      alerts: [],
      reconnectAttempt: 0,
      maxRetries,
      lastBackoffMs: null,
      lastReason: null,
      updatedAt: new Date().toISOString(),
      parser: new FfmpegMetricsParser(),
    };
    this.records.set(videoId, record);
    return this.toSnapshot(record);
  }

  public recordStderrChunk(videoId: string, userId: string, chunk: string): StreamMetrics[] {
    const record = this.ensureRecord(videoId, userId);
    const parsed = record.parser.pushChunk(chunk);
    for (const sample of parsed) {
      this.recordMetrics(videoId, userId, sample);
    }
    return parsed;
  }

  public recordMetrics(
    videoId: string,
    userId: string,
    metrics: StreamMetrics,
  ): StreamHealthSnapshot {
    const record = this.ensureRecord(videoId, userId);
    const previousState = record.state;
    const previousDropped = record.metrics?.droppedFrames ?? metrics.droppedFrames;
    const droppedDelta = Math.max(0, metrics.droppedFrames - previousDropped);

    const degradationReasons: string[] = [];
    if (metrics.fps > 0 && metrics.fps < this.thresholds.minFps) {
      degradationReasons.push(`Frame rate dropped to ${metrics.fps.toFixed(1)} FPS`);
    }
    if (metrics.bitrateKbps > 0 && metrics.bitrateKbps < this.thresholds.minBitrateKbps) {
      degradationReasons.push(`Bitrate fell to ${Math.round(metrics.bitrateKbps)} kbps`);
    }
    if (metrics.speed > 0 && metrics.speed < this.thresholds.minSpeed) {
      degradationReasons.push(`Playback speed slowed to ${metrics.speed.toFixed(2)}x`);
    }
    if (droppedDelta >= this.thresholds.maxDroppedFramesDelta) {
      degradationReasons.push(`Dropped ${droppedDelta} frames in the last interval`);
    }

    const nextState: StreamHealthState = degradationReasons.length > 0 ? "Degraded" : "Healthy";

    record.metrics = { ...metrics };
    record.history.push({ ...metrics });
    if (record.history.length > this.thresholds.historyLimit) {
      record.history.splice(0, record.history.length - this.thresholds.historyLimit);
    }

    record.state = nextState;
    record.updatedAt = metrics.timestamp || new Date().toISOString();

    if (nextState === "Degraded") {
      const reason = degradationReasons.join("; ");
      record.lastReason = reason;
      if (previousState !== "Degraded") {
        this.pushAlert(record, {
          kind: "degradation",
          severity: "warning",
          message: `Stream quality degraded: ${reason}`,
        });
      }
    } else if (previousState === "Reconnecting" || previousState === "Degraded") {
      const recoveredFrom = previousState === "Reconnecting" ? "connection drop" : "quality degradation";
      record.reconnectAttempt = 0;
      record.lastBackoffMs = null;
      record.lastReason = null;
      this.pushAlert(record, {
        kind: "recovered",
        severity: "info",
        message: `Broadcast recovered from ${recoveredFrom} and is streaming normally.`,
      });
    } else {
      record.reconnectAttempt = 0;
      record.lastBackoffMs = null;
      record.lastReason = null;
    }

    const snapshot = this.toSnapshot(record);
    this.emit(snapshot);
    return snapshot;
  }

  public recordReconnectAttempt(
    videoId: string,
    userId: string,
    attempt: number,
    maxRetries: number,
    delayMs: number,
    reason: string,
  ): StreamHealthSnapshot {
    const record = this.ensureRecord(videoId, userId);
    const safeReason = sanitizeDiagnostics(reason);

    record.state = "Reconnecting";
    record.reconnectAttempt = attempt;
    record.maxRetries = maxRetries;
    record.lastBackoffMs = delayMs;
    record.lastReason = safeReason;
    record.updatedAt = new Date().toISOString();
    record.parser.reset();

    this.pushAlert(record, {
      kind: "reconnect_attempt",
      severity: "warning",
      message: `Connection interrupted. Reconnecting automatically (attempt ${attempt} of ${maxRetries}) in ${Math.max(1, Math.round(delayMs / 1000))}s.`,
      attempt,
      maxRetries,
      delayMs,
      diagnostics: safeReason,
    });

    const snapshot = this.toSnapshot(record);
    this.emit(snapshot);
    return snapshot;
  }

  public recordFailure(
    videoId: string,
    userId: string,
    reason: string,
  ): StreamHealthSnapshot {
    const record = this.ensureRecord(videoId, userId);
    const safeReason = sanitizeDiagnostics(reason);

    record.state = "Failed";
    record.lastReason = safeReason;
    record.updatedAt = new Date().toISOString();
    record.parser.reset();

    this.pushAlert(record, {
      kind: "unrecoverable_failure",
      severity: "error",
      message: "Broadcast stopped unexpectedly and could not be recovered automatically. Check your destination key and try restarting.",
      diagnostics: safeReason,
    });

    const snapshot = this.toSnapshot(record);
    this.emit(snapshot);
    return snapshot;
  }

  public getSnapshot(videoId: string, userId?: string): StreamHealthSnapshot | null {
    const record = this.records.get(videoId);
    if (!record) return null;
    if (userId && record.userId !== userId) return null;
    return this.toSnapshot(record);
  }

  public listSnapshots(userId?: string): StreamHealthSnapshot[] {
    const list: StreamHealthSnapshot[] = [];
    for (const record of this.records.values()) {
      if (userId && record.userId !== userId) continue;
      list.push(this.toSnapshot(record));
    }
    return list;
  }

  public removeStream(videoId: string): boolean {
    this.listeners.delete(videoId);
    return this.records.delete(videoId);
  }

  public subscribe(videoId: string, listener: SnapshotListener): () => void {
    let set = this.listeners.get(videoId);
    if (!set) {
      set = new Set();
      this.listeners.set(videoId, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(videoId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.listeners.delete(videoId);
    };
  }

  public subscribeAll(listener: SnapshotListener): () => void {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }

  private ensureRecord(videoId: string, userId: string): StreamRecord {
    const existing = this.records.get(videoId);
    if (existing) {
      existing.userId = userId;
      return existing;
    }
    this.registerStream(videoId, userId);
    return this.records.get(videoId)!;
  }

  private pushAlert(
    record: StreamRecord,
    input: {
      kind: AlertKind;
      severity: AlertSeverity;
      message: string;
      attempt?: number;
      maxRetries?: number;
      delayMs?: number;
      diagnostics?: string;
    },
  ): void {
    const alert: StreamAlert = {
      id: randomUUID(),
      videoId: record.videoId,
      userId: record.userId,
      kind: input.kind,
      severity: input.severity,
      message: input.message,
      timestamp: new Date().toISOString(),
      ...(input.attempt !== undefined ? { attempt: input.attempt } : {}),
      ...(input.maxRetries !== undefined ? { maxRetries: input.maxRetries } : {}),
      ...(input.delayMs !== undefined ? { delayMs: input.delayMs } : {}),
      ...(input.diagnostics !== undefined ? { diagnostics: input.diagnostics } : {}),
    };

    record.alerts.unshift(alert);
    if (record.alerts.length > this.thresholds.alertLimit) {
      record.alerts.length = this.thresholds.alertLimit;
    }
  }

  private emit(snapshot: StreamHealthSnapshot): void {
    const streamListeners = this.listeners.get(snapshot.videoId);
    if (streamListeners) {
      for (const listener of streamListeners) {
        listener(snapshot);
      }
    }
    for (const listener of this.globalListeners) {
      listener(snapshot);
    }
  }

  private toSnapshot(record: StreamRecord): StreamHealthSnapshot {
    return {
      videoId: record.videoId,
      userId: record.userId,
      state: record.state,
      metrics: record.metrics ? { ...record.metrics } : null,
      history: record.history.map((m) => ({ ...m })),
      alerts: record.alerts.map((a) => ({ ...a })),
      reconnectAttempt: record.reconnectAttempt,
      maxRetries: record.maxRetries,
      lastBackoffMs: record.lastBackoffMs,
      lastReason: record.lastReason,
      updatedAt: record.updatedAt,
    };
  }
}

/**
 * Convenience hook factory matching `WatchdogOptions` in `apps/worker/src/watchdog.ts`.
 */
export function createWatchdogTelemetryHooks(
  videoId: string,
  userId: string,
  hub: StreamTelemetryHub = telemetryHub,
) {
  hub.registerStream(videoId, userId);

  return {
    onStderr: (line: string) => {
      hub.recordStderrChunk(videoId, userId, line);
    },
    onReconnecting: (attempt: number, maxRetries: number, delayMs: number, reason: string) => {
      hub.recordReconnectAttempt(videoId, userId, attempt, maxRetries, delayMs, reason);
    },
    onFailed: (reason: string) => {
      hub.recordFailure(videoId, userId, reason);
    },
    onStopped: () => {
      hub.removeStream(videoId);
    },
  };
}

export const telemetryHub = new StreamTelemetryHub();
