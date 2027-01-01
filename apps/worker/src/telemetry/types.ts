export type StreamHealthState = "Healthy" | "Degraded" | "Reconnecting" | "Failed";

export type AlertSeverity = "info" | "warning" | "error";

export type AlertKind =
  | "degradation"
  | "reconnect_attempt"
  | "recovered"
  | "unrecoverable_failure";

export interface StreamMetrics {
  fps: number;
  bitrateKbps: number;
  speed: number;
  droppedFrames: number;
  uptimeSec: number;
  timestamp: string;
}

export interface StreamAlert {
  id: string;
  videoId: string;
  userId: string;
  kind: AlertKind;
  severity: AlertSeverity;
  message: string;
  timestamp: string;
  attempt?: number;
  maxRetries?: number;
  delayMs?: number;
  diagnostics?: string;
}

export interface StreamHealthSnapshot {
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
}

export interface HealthThresholds {
  minFps: number;
  minBitrateKbps: number;
  minSpeed: number;
  maxDroppedFramesDelta: number;
  historyLimit: number;
  alertLimit: number;
}

export const DEFAULT_HEALTH_THRESHOLDS: HealthThresholds = {
  minFps: 20,
  minBitrateKbps: 1000,
  minSpeed: 0.9,
  maxDroppedFramesDelta: 5,
  historyLimit: 120,
  alertLimit: 50,
};
