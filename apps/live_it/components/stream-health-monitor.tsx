"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gauge,
  Radio,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  XCircle,
} from "lucide-react"
import {
  buildSparklinePath,
  formatBitrate,
  formatUptime,
  getHealthSummary,
  type StreamAlert,
  type StreamHealthSnapshot,
  type TelemetryResponse,
} from "@/lib/telemetry"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

function AlertIcon({ severity }: { severity: StreamAlert["severity"] }) {
  if (severity === "error") {
    return <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
  }
  if (severity === "warning") {
    return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
  }
  return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
}

function BitrateSparkline({ values }: { values: number[] }) {
  const width = 560
  const height = 110
  const { linePath, areaPath, min, max, avg } = useMemo(
    () => buildSparklinePath(values, width, height, 10),
    [values],
  )

  if (values.length === 0) {
    return (
      <div className="flex h-[110px] items-center justify-center rounded-lg border border-dashed border-border/70 bg-muted/20 text-xs text-muted-foreground">
        Waiting for live bitrate samples…
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[110px] w-full overflow-visible"
        role="img"
        aria-label="Recent broadcast bitrate trend"
      >
        <defs>
          <linearGradient id="bitrate-sparkline-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.28" />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line
          x1="10"
          y1={height / 2}
          x2={width - 10}
          y2={height / 2}
          stroke="currentColor"
          strokeOpacity="0.08"
          strokeDasharray="4 4"
        />
        {areaPath && <path d={areaPath} fill="url(#bitrate-sparkline-fill)" />}
        <path
          d={linePath}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground">
        <span>Min {formatBitrate(min)}</span>
        <span>Avg {formatBitrate(avg)}</span>
        <span>Peak {formatBitrate(max)}</span>
      </div>
    </div>
  )
}

export function StreamHealthMonitor() {
  const [data, setData] = useState<TelemetryResponse | null>(null)
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null)
  const [connectionState, setConnectionState] = useState<"connecting" | "live" | "fallback">(
    "connecting",
  )
  const [refreshing, setRefreshing] = useState(false)

  const refreshSnapshot = useCallback(async () => {
    setRefreshing(true)
    try {
      const response = await fetch("/api/telemetry", { cache: "no-store" })
      if (!response.ok) {
        setConnectionState("fallback")
        return
      }
      const payload = (await response.json()) as TelemetryResponse
      setData(payload)
      setConnectionState("live")
    } catch {
      setConnectionState("fallback")
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    const source = new EventSource("/api/telemetry?stream=1")

    const handleTelemetry = (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data) as TelemetryResponse
        setData(payload)
        setConnectionState("live")
      } catch {
        setConnectionState("fallback")
      }
    }

    source.addEventListener("telemetry", handleTelemetry as EventListener)
    source.onerror = () => {
      setConnectionState("fallback")
    }

    return () => {
      source.removeEventListener("telemetry", handleTelemetry as EventListener)
      source.close()
    }
  }, [])

  const streams = data?.streams ?? []
  const activeStream: StreamHealthSnapshot | null = useMemo(() => {
    if (streams.length === 0) return null
    if (selectedVideoId) {
      const match = streams.find((s) => s.videoId === selectedVideoId)
      if (match) return match
    }
    return streams[0]
  }, [streams, selectedVideoId])

  const bitrateSeries = useMemo(
    () => activeStream?.history.map((sample) => sample.bitrateKbps) ?? [],
    [activeStream],
  )

  const summary = activeStream ? getHealthSummary(activeStream.state) : null

  return (
    <div className="space-y-6">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/70 px-4 py-3 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-3">
          {summary && activeStream ? (
            <span
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-xs font-medium",
                summary.pillClass,
              )}
            >
              <span className={cn("h-2 w-2 rounded-full", summary.dotClass)} />
              {summary.label}
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/70 px-3 py-1 font-mono text-xs font-medium text-muted-foreground">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/50" />
              Standby
            </span>
          )}

          <span className="text-xs text-muted-foreground">
            {connectionState === "live"
              ? "Live updates connected"
              : connectionState === "connecting"
                ? "Connecting to live updates…"
                : "Live feed paused — click refresh to retry"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {streams.length > 1 && (
            <select
              aria-label="Select active broadcast"
              value={activeStream?.videoId ?? ""}
              onChange={(e) => setSelectedVideoId(e.target.value)}
              className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
            >
              {streams.map((stream) => (
                <option key={stream.videoId} value={stream.videoId}>
                  Broadcast {stream.videoId.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshSnapshot()}
            disabled={refreshing}
            className="h-8 bg-transparent text-xs"
          >
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshing && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Unavailable Banner */}
      {data && !data.available && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <p className="font-medium text-amber-100">Health metrics temporarily unavailable</p>
            <p className="text-xs text-amber-200/80">
              {data.message ??
                "We could not load live broadcast metrics right now. Your active stream is not affected by this notice."}
            </p>
          </div>
        </div>
      )}

      {/* Standby / Empty State */}
      {!activeStream ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-secondary/60">
            <Radio className="h-5 w-5 text-muted-foreground" />
          </div>
          <h2 className="text-base font-semibold text-foreground">No active broadcast right now</h2>
          <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
            Once you go live, this dashboard tracks stream stability, frame rate, bitrate trends,
            and automatic recovery events in real time.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="sm">
              <Link href="/video-library">Go to Video Library</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="bg-transparent">
              <Link href="/studio">Open Studio</Link>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Actionable Health Banner */}
          {summary && activeStream.state !== "Healthy" && (
            <div
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start sm:justify-between",
                summary.bannerClass,
              )}
            >
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold">
                    {activeStream.state === "Reconnecting"
                      ? `Reconnecting broadcast (attempt ${activeStream.reconnectAttempt} of ${activeStream.maxRetries})`
                      : activeStream.state === "Failed"
                        ? "Broadcast stopped and needs attention"
                        : "Stream quality degraded"}
                  </p>
                  <p className="text-xs opacity-90">{summary.description}</p>
                  {activeStream.state === "Reconnecting" && activeStream.lastBackoffMs !== null && (
                    <p className="font-mono text-[11px] opacity-80">
                      Next retry scheduled in {Math.max(1, Math.round(activeStream.lastBackoffMs / 1000))}s
                    </p>
                  )}
                </div>
              </div>
              {activeStream.state === "Failed" && (
                <Button asChild size="sm" variant="secondary" className="shrink-0">
                  <Link href="/studio">Restart in Studio</Link>
                </Button>
              )}
            </div>
          )}

          {/* Metric Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card/70 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Uptime</span>
                <Clock className="h-3.5 w-3.5" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {formatUptime(activeStream.metrics?.uptimeSec)}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">Continuous broadcast time</p>
            </div>

            <div className="rounded-xl border border-border bg-card/70 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Bitrate</span>
                <Activity className="h-3.5 w-3.5" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {formatBitrate(activeStream.metrics?.bitrateKbps)}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">Current delivery throughput</p>
            </div>

            <div className="rounded-xl border border-border bg-card/70 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Frame Rate</span>
                <Gauge className="h-3.5 w-3.5" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {activeStream.metrics?.fps ? `${activeStream.metrics.fps.toFixed(1)} FPS` : "—"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Speed {activeStream.metrics?.speed ? `${activeStream.metrics.speed.toFixed(2)}x` : "—"}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card/70 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Dropped Frames</span>
                <AlertTriangle className="h-3.5 w-3.5" />
              </div>
              <p
                className={cn(
                  "mt-2 font-mono text-2xl font-semibold tracking-tight",
                  (activeStream.metrics?.droppedFrames ?? 0) > 10
                    ? "text-amber-400"
                    : "text-foreground",
                )}
              >
                {activeStream.metrics?.droppedFrames ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">Cumulative this session</p>
            </div>
          </div>

          {/* Bitrate Sparkline + Event Timeline */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-xl border border-border bg-card/70 p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Bitrate Trend</h2>
                  <p className="text-xs text-muted-foreground">
                    Rolling history across recent broadcast intervals
                  </p>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {activeStream.history.length} samples
                </span>
              </div>
              <BitrateSparkline values={bitrateSeries} />
            </div>

            <div className="rounded-xl border border-border bg-card/70 p-5">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-foreground">Recent Events</h2>
                <p className="text-xs text-muted-foreground">
                  Quality alerts and automatic recovery actions
                </p>
              </div>
              {activeStream.alerts.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 bg-muted/20 px-4 py-8 text-center">
                  <CheckCircle2 className="mb-2 h-5 w-5 text-emerald-400" />
                  <p className="text-xs font-medium text-foreground">All systems steady</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    No interruptions or quality warnings recorded.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {activeStream.alerts.slice(0, 8).map((alert) => (
                    <li
                      key={alert.id}
                      className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-background/50 p-3"
                    >
                      <AlertIcon severity={alert.severity} />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs leading-relaxed text-foreground">{alert.message}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {new Date(alert.timestamp).toLocaleTimeString()}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
