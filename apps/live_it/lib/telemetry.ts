export type StreamHealthState = "Healthy" | "Degraded" | "Reconnecting" | "Failed"

export type AlertSeverity = "info" | "warning" | "error"

export type AlertKind =
  | "degradation"
  | "reconnect_attempt"
  | "recovered"
  | "unrecoverable_failure"

export interface StreamMetrics {
  fps: number
  bitrateKbps: number
  speed: number
  droppedFrames: number
  uptimeSec: number
  timestamp: string
}

export interface StreamAlert {
  id: string
  videoId: string
  userId: string
  kind: AlertKind
  severity: AlertSeverity
  message: string
  timestamp: string
  attempt?: number
  maxRetries?: number
  delayMs?: number
  diagnostics?: string
}

export interface StreamHealthSnapshot {
  videoId: string
  userId: string
  state: StreamHealthState
  metrics: StreamMetrics | null
  history: StreamMetrics[]
  alerts: StreamAlert[]
  reconnectAttempt: number
  maxRetries: number
  lastBackoffMs: number | null
  lastReason: string | null
  updatedAt: string
}

export interface TelemetryResponse {
  streams: StreamHealthSnapshot[]
  available: boolean
  message?: string
  updatedAt: string
}

export function formatUptime(totalSeconds: number | null | undefined): string {
  if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return "00:00:00"
  }
  const sec = Math.floor(totalSeconds)
  const hours = Math.floor(sec / 3600)
  const minutes = Math.floor((sec % 3600) / 60)
  const seconds = sec % 60
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":")
}

export function formatBitrate(kbps: number | null | undefined): string {
  if (!kbps || !Number.isFinite(kbps) || kbps <= 0) return "—"
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(2)} Mbps`
  return `${Math.round(kbps)} kbps`
}

export function getHealthSummary(state: StreamHealthState): {
  label: string
  description: string
  pillClass: string
  dotClass: string
  bannerClass: string
} {
  switch (state) {
    case "Healthy":
      return {
        label: "Healthy",
        description: "Your broadcast is delivering smoothly with steady frame rate and bitrate.",
        pillClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
        dotClass: "bg-emerald-400",
        bannerClass: "border-emerald-500/25 bg-emerald-500/5 text-emerald-200",
      }
    case "Degraded":
      return {
        label: "Degraded",
        description:
          "Broadcast quality has dipped below target levels. Check your source quality and network stability.",
        pillClass: "border-amber-500/35 bg-amber-500/10 text-amber-400",
        dotClass: "bg-amber-400 animate-pulse",
        bannerClass: "border-amber-500/35 bg-amber-500/10 text-amber-200",
      }
    case "Reconnecting":
      return {
        label: "Reconnecting",
        description:
          "Connection was briefly interrupted. Automatic recovery is in progress to bring your broadcast back.",
        pillClass: "border-sky-500/35 bg-sky-500/10 text-sky-400",
        dotClass: "bg-sky-400 animate-ping",
        bannerClass: "border-sky-500/35 bg-sky-500/10 text-sky-200",
      }
    case "Failed":
      return {
        label: "Failed",
        description:
          "Your broadcast could not be recovered automatically. Review your destination stream key and restart from the Studio.",
        pillClass: "border-rose-500/35 bg-rose-500/10 text-rose-400",
        dotClass: "bg-rose-400",
        bannerClass: "border-rose-500/35 bg-rose-500/10 text-rose-200",
      }
  }
}

export function buildSparklinePath(
  values: number[],
  width: number,
  height: number,
  padding = 6,
): { linePath: string; areaPath: string; min: number; max: number; avg: number } {
  if (values.length === 0) {
    return { linePath: "", areaPath: "", min: 0, max: 0, avg: 0 }
  }

  const min = Math.min(...values)
  const max = Math.max(...values)
  const avg = Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
  const span = Math.max(max - min, 1)
  const usableWidth = Math.max(width - padding * 2, 1)
  const usableHeight = Math.max(height - padding * 2, 1)

  const points = values.map((val, idx) => {
    const x =
      values.length === 1
        ? padding + usableWidth / 2
        : padding + (idx / (values.length - 1)) * usableWidth
    const normalized = (val - min) / span
    const y = padding + (1 - normalized) * usableHeight
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) }
  })

  const linePath = points
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x},${pt.y}`)
    .join(" ")

  const first = points[0]
  const last = points[points.length - 1]
  const baseline = Number((height - padding).toFixed(2))
  const areaPath =
    points.length > 1
      ? `${linePath} L${last.x},${baseline} L${first.x},${baseline} Z`
      : ""

  return { linePath, areaPath, min, max, avg }
}
