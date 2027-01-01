"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Clock,
  Download,
  Globe,
  RefreshCw,
  ShieldAlert,
  Timer,
  TrendingUp,
  Tv,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import type {
  AnalyticsSource,
  AudienceComparisonReport,
  DestinationAudienceSnapshot,
  DestinationConnectionStatus,
  DestinationPlatform,
} from "@/lib/analytics/types"

interface PlatformVisual {
  name: string
  badgeClass: string
  dotClass: string
}

const PLATFORM_VISUALS: Record<DestinationPlatform, PlatformVisual> = {
  youtube: {
    name: "YouTube",
    badgeClass: "border-red-500/30 bg-red-500/10 text-red-400",
    dotClass: "bg-red-500",
  },
  twitch: {
    name: "Twitch",
    badgeClass: "border-purple-500/30 bg-purple-500/10 text-purple-400",
    dotClass: "bg-purple-500",
  },
  kick: {
    name: "Kick",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    dotClass: "bg-emerald-500",
  },
  facebook: {
    name: "Facebook",
    badgeClass: "border-blue-500/30 bg-blue-500/10 text-blue-400",
    dotClass: "bg-blue-500",
  },
  linkedin: {
    name: "LinkedIn",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-400",
    dotClass: "bg-sky-500",
  },
  custom_rtmp: {
    name: "Custom RTMP",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    dotClass: "bg-amber-500",
  },
}

const SOURCE_LABELS: Record<AnalyticsSource, string> = {
  provider_api: "Provider API",
  relay_telemetry: "Relay Telemetry",
  unavailable: "Unavailable",
}

const STATUS_BADGE: Record<
  DestinationConnectionStatus,
  { label: string; className: string }
> = {
  connected: {
    label: "Connected",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  },
  disconnected: {
    label: "Disconnected",
    className: "border-border bg-secondary/70 text-muted-foreground",
  },
  unauthorized: {
    label: "Unauthorized",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  },
  error: {
    label: "Error",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
}

function formatFreshness(iso: string | null, timezone: string): string {
  if (!iso) return "No sample yet"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "Invalid timestamp"
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

function MetricCell({
  label,
  value,
  suffix,
}: {
  label: string
  value: number | null
  suffix?: string
}) {
  return (
    <div className="rounded-lg border border-border/70 bg-background/60 p-3">
      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      {value === null ? (
        <div className="mt-1.5">
          <Badge
            variant="outline"
            className="border-amber-500/30 bg-amber-500/10 font-mono text-[10px] uppercase tracking-wide text-amber-400"
          >
            Unavailable
          </Badge>
        </div>
      ) : (
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className="font-mono text-xl font-semibold text-foreground">
            {value.toLocaleString("en-US")}
          </span>
          {suffix ? (
            <span className="text-[11px] text-muted-foreground">{suffix}</span>
          ) : null}
          {value === 0 ? (
            <Badge
              variant="secondary"
              className="ml-1 font-mono text-[9px] uppercase text-muted-foreground"
            >
              Verified 0
            </Badge>
          ) : null}
        </div>
      )}
    </div>
  )
}

function SummaryMetricCard({
  title,
  subtitle,
  value,
  icon: Icon,
  suffix,
}: {
  title: string
  subtitle: string
  value: number | null
  icon: typeof Activity
  suffix?: string
}) {
  return (
    <Card className="border-border bg-card">
      <CardContent className="flex items-start justify-between p-4">
        <div className="space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            {title}
          </p>
          {value === null ? (
            <div className="pt-0.5">
              <Badge
                variant="outline"
                className="border-amber-500/30 bg-amber-500/10 font-mono text-[10px] uppercase text-amber-400"
              >
                Unavailable
              </Badge>
            </div>
          ) : (
            <p className="font-mono text-2xl font-semibold tracking-tight text-foreground">
              {value.toLocaleString("en-US")}
              {suffix ? (
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  {suffix}
                </span>
              ) : null}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary/70 text-foreground">
          <Icon className="h-4 w-4" />
        </div>
      </CardContent>
    </Card>
  )
}

function DestinationComparisonCard({
  dest,
}: {
  dest: DestinationAudienceSnapshot
}) {
  const platform =
    PLATFORM_VISUALS[dest.platform] ?? PLATFORM_VISUALS.custom_rtmp
  const status = STATUS_BADGE[dest.connectionStatus] ?? STATUS_BADGE.disconnected

  return (
    <Card className="border-border bg-card transition-colors hover:border-primary/40">
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn("h-2 w-2 shrink-0 rounded-full", platform.dotClass)}
              />
              <CardTitle className="truncate text-sm font-semibold">
                {dest.label}
              </CardTitle>
              <Badge
                variant="outline"
                className={cn(
                  "font-mono text-[10px] uppercase tracking-wider",
                  platform.badgeClass,
                )}
              >
                {platform.name}
              </Badge>
            </div>
            <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px]">
              <span>Source: {SOURCE_LABELS[dest.source]}</span>
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3 w-3" />
                {dest.timezone}
              </span>
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn("font-mono text-[10px] uppercase", status.className)}
            >
              {status.label}
            </Badge>
            {dest.isStale ? (
              <Badge
                variant="outline"
                className="border-amber-500/30 bg-amber-500/10 font-mono text-[10px] uppercase text-amber-400"
              >
                Stale
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 font-mono text-[10px] uppercase text-emerald-400"
              >
                Fresh
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="grid gap-2.5 sm:grid-cols-3">
          <MetricCell label="Live Viewers" value={dest.liveViewers} />
          <MetricCell label="Peak Viewers" value={dest.peakViewers} />
          <MetricCell
            label="Watch Time"
            value={dest.watchTimeMinutes}
            suffix="min"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            Updated: {formatFreshness(dest.freshnessAt, dest.timezone)}
          </span>
          {dest.statusDetail ? (
            <span className="truncate text-muted-foreground">
              {dest.statusDetail}
            </span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

export function AudienceComparisonPanel() {
  const { toast } = useToast()
  const [report, setReport] = useState<AudienceComparisonReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [timezone, setTimezone] = useState("UTC")

  useEffect(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (detected) setTimezone(detected)
    } catch {
      setTimezone("UTC")
    }
  }, [])

  const loadReport = useCallback(
    async (tz: string, isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true)
      try {
        const res = await fetch(
          `/api/analytics/destinations?timezone=${encodeURIComponent(tz)}`,
          { cache: "no-store" },
        )
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.report) {
          throw new Error(data.error ?? "Failed to load audience analytics")
        }
        setReport(data.report as AudienceComparisonReport)
      } catch (err) {
        toast({
          title: "Could not load audience analytics",
          description: err instanceof Error ? err.message : undefined,
          variant: "destructive",
        })
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    void loadReport(timezone)
  }, [loadReport, timezone])

  const exportUrl = `/api/analytics/destinations/export?timezone=${encodeURIComponent(timezone)}`

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
          <Badge variant="secondary" className="gap-1.5 font-mono text-[11px]">
            <Globe className="h-3 w-3" />
            {report?.timezone ?? timezone}
          </Badge>
          {report ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Generated {formatFreshness(report.generatedAt, report.timezone)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2 bg-transparent"
            disabled={refreshing}
            onClick={() => void loadReport(timezone, true)}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            className="gap-2"
            disabled={!report || report.destinations.length === 0}
            asChild
          >
            <a href={exportUrl} download="audience-analytics-destinations.csv">
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
          </Button>
        </div>
      </div>

      {/* Overlap Disclosure Callout */}
      <div
        role="note"
        aria-label="Cross-platform viewer overlap disclosure"
        className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="space-y-1">
          <p className="font-semibold text-amber-300">
            Overlap Disclosure — Non-Unique Combined Figures
          </p>
          <p className="leading-relaxed text-amber-100/90">
            {report?.overlapDisclosure ??
              "Cross-platform figures are provider-reported per destination and may include overlapping viewers watching on more than one platform simultaneously. Gross sums are NOT unique combined viewers."}
          </p>
        </div>
      </div>

      {/* Gross Summary KPIs */}
      {report ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryMetricCard
            title="Gross Live Sum"
            subtitle="May overlap · not unique viewers"
            value={report.summary.grossLiveViewers}
            icon={Activity}
          />
          <SummaryMetricCard
            title="Gross Peak Sum"
            subtitle="Sum of per-destination peaks"
            value={report.summary.grossPeakViewersSum}
            icon={TrendingUp}
          />
          <SummaryMetricCard
            title="Gross Watch Time"
            subtitle="Provider-reported total minutes"
            value={report.summary.grossWatchTimeMinutes}
            icon={Timer}
            suffix="min"
          />
          <Card className="border-border bg-card">
            <CardContent className="flex items-start justify-between p-4">
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  Reporting Channels
                </p>
                <p className="font-mono text-2xl font-semibold tracking-tight text-foreground">
                  {report.summary.reportingDestinations}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    / {report.summary.totalDestinations}
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {report.summary.unavailableDestinations} unavailable
                </p>
              </div>
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                <BarChart3 className="h-4 w-4" />
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Loading */}
      {loading ? (
        <Card className="border-border bg-card">
          <CardContent className="py-12 text-center text-xs text-muted-foreground">
            Loading cross-destination audience analytics…
          </CardContent>
        </Card>
      ) : null}

      {/* Empty state */}
      {!loading && report && report.destinations.length === 0 ? (
        <Card className="border-dashed border-border bg-card/50">
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground">
              <Tv className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                No stream destinations configured
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Connect YouTube, Twitch, Kick, Facebook, LinkedIn, or custom RTMP channels to compare provider-reported audience metrics.
              </p>
            </div>
            <Button asChild size="sm" variant="outline" className="mt-1 bg-transparent">
              <Link href="/destinations">Configure Destinations</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* Per-Destination Cards */}
      {!loading && report && report.destinations.length > 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Per-Destination Audience Performance
              </h2>
              <p className="text-xs text-muted-foreground">
                Unavailable metrics are shown explicitly and are never converted to 0.
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
              Stale after {Math.round(report.staleThresholdSeconds / 60)} min
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {report.destinations.map((dest) => (
              <DestinationComparisonCard key={dest.destinationId} dest={dest} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
