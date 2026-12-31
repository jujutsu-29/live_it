"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Film,
  KeyRound,
  Library,
  Play,
  Radio,
  RefreshCw,
  Square,
  Upload,
  XCircle,
  Youtube,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { fetchVideos } from "@/lib/actions/videos"
import { getUserStreamKey } from "@/lib/actions/user"

type VideoStatus = "active" | "deleted" | "streaming" | "stopped" | "failed"

interface DashboardVideo {
  id: string
  title: string
  thumbnail: string | null
  duration: number | null
  size: string | null
  url: string | null
  addedDate: Date | string
  description: string | null
  status: VideoStatus
  live_startedAt: Date | string | null
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
  }
  return `${minutes}:${secs.toString().padStart(2, "0")}`
}

function formatDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return "Unknown date"
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

function getStatusMeta(status: VideoStatus) {
  switch (status) {
    case "streaming":
      return {
        label: "ON AIR",
        icon: <Radio className="h-3.5 w-3.5" />,
        className: "border-primary/40 bg-primary/15 text-primary",
      }
    case "active":
      return {
        label: "Ready",
        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
        className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
      }
    case "stopped":
      return {
        label: "Stopped",
        icon: <Square className="h-3.5 w-3.5" />,
        className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
      }
    case "failed":
      return {
        label: "Failed",
        icon: <XCircle className="h-3.5 w-3.5" />,
        className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
      }
    default:
      return {
        label: status,
        icon: <AlertCircle className="h-3.5 w-3.5" />,
        className: "border-border bg-secondary text-muted-foreground",
      }
  }
}

export default function DashboardPage() {
  const { data: session, status: sessionStatus } = useSession()
  const userId = session?.user?.id

  const [videos, setVideos] = useState<DashboardVideo[]>([])
  const [hasStreamKey, setHasStreamKey] = useState(false)
  const [youtubeHandle, setYoutubeHandle] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadDashboardData = useCallback(async () => {
    if (!userId) return

    setIsLoading(true)
    setError(null)

    try {
      const [fetchedVideos, userStreamData] = await Promise.all([
        fetchVideos(userId),
        getUserStreamKey(userId),
      ])

      const visibleVideos = (fetchedVideos as DashboardVideo[]).filter(
        (video) => video.status !== "deleted"
      )
      setVideos(visibleVideos)
      setHasStreamKey(Boolean(userStreamData?.streamKey))
      setYoutubeHandle(userStreamData?.youtubeUserName ?? null)
    } catch (err) {
      console.error("Failed to load dashboard data:", err)
      setError("Could not load your dashboard data. Please try again.")
    } finally {
      setIsLoading(false)
    }
  }, [userId])

  useEffect(() => {
    if (sessionStatus === "loading") return
    if (!userId) {
      setIsLoading(false)
      return
    }

    void loadDashboardData()
  }, [sessionStatus, userId, loadDashboardData])

  const metrics = useMemo(() => {
    const liveVideos = videos.filter((v) => v.status === "streaming")
    const readyVideos = videos.filter((v) => v.status === "active")
    const stoppedVideos = videos.filter((v) => v.status === "stopped")
    const failedVideos = videos.filter((v) => v.status === "failed")

    return {
      total: videos.length,
      liveVideo: liveVideos[0] ?? null,
      liveCount: liveVideos.length,
      readyCount: readyVideos.length,
      stoppedCount: stoppedVideos.length,
      failedCount: failedVideos.length,
      liveVideos,
      readyVideos,
      stoppedVideos,
      failedVideos,
    }
  }, [videos])

  const showLoading = sessionStatus === "loading" || isLoading

  const renderVideoRows = (items: DashboardVideo[], emptyMessage: string) => {
    if (items.length === 0) {
      return (
        <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </div>
      )
    }

    return items.map((video) => {
      const statusMeta = getStatusMeta(video.status)
      return (
        <div
          key={video.id}
          className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-4 transition-colors hover:border-border/80 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <Badge
              variant="outline"
              className={`w-fit shrink-0 gap-1.5 font-mono text-[10px] uppercase tracking-wider ${statusMeta.className}`}
            >
              {statusMeta.icon}
              {statusMeta.label}
            </Badge>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-medium text-foreground">{video.title}</h3>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span>Added {formatDate(video.addedDate)}</span>
                {typeof video.duration === "number" && video.duration > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatDuration(video.duration)}</span>
                  </>
                )}
                {video.size && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{video.size}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              asChild
              size="sm"
              variant={video.status === "streaming" ? "default" : "outline"}
              className={video.status === "streaming" ? "h-8" : "h-8 bg-transparent"}
            >
              <Link href="/video-library">
                {video.status === "streaming" ? (
                  <>
                    <Radio className="mr-1.5 h-3.5 w-3.5" />
                    Manage Live
                  </>
                ) : (
                  <>
                    <Play className="mr-1.5 h-3.5 w-3.5" />
                    Open in Library
                  </>
                )}
              </Link>
            </Button>
          </div>
        </div>
      )
    })
  }

  return (
    <AuthGuard>
      <AppShell
        title="Dashboard"
        description="Live overview of your videos, broadcast status, and YouTube destination."
        headerActions={
          <Button asChild size="sm" className="h-8 gap-1.5">
            <Link href="/video-library">
              <Library className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Video Library</span>
            </Link>
          </Button>
        }
      >
        <div className="space-y-6">
          {/* KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Total Videos */}
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Total Videos
                </span>
                <Film className="h-4 w-4 text-muted-foreground" />
              </div>
              {showLoading ? (
                <>
                  <Skeleton className="mt-3 h-7 w-16" />
                  <Skeleton className="mt-2 h-3.5 w-28" />
                </>
              ) : error ? (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-muted-foreground">—</div>
                  <p className="mt-1 text-xs text-muted-foreground">Unavailable</p>
                </>
              ) : (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                    {metrics.total}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {metrics.readyCount} ready to stream
                  </p>
                </>
              )}
            </div>

            {/* 2. Broadcast Status */}
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Broadcast Status
                </span>
                <Radio
                  className={`h-4 w-4 ${
                    !showLoading && metrics.liveVideo ? "text-primary" : "text-muted-foreground"
                  }`}
                />
              </div>
              {showLoading ? (
                <>
                  <Skeleton className="mt-3 h-7 w-24" />
                  <Skeleton className="mt-2 h-3.5 w-36" />
                </>
              ) : error ? (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-muted-foreground">—</div>
                  <p className="mt-1 text-xs text-muted-foreground">Unavailable</p>
                </>
              ) : metrics.liveVideo ? (
                <>
                  <div className="mt-2.5 flex items-center gap-2 font-mono text-2xl font-semibold text-primary">
                    <span className="h-2.5 w-2.5 rounded-full bg-primary animate-pulse" />
                    ON AIR
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground" title={metrics.liveVideo.title}>
                    {metrics.liveVideo.title}
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-foreground">
                    Standby
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">No active broadcast</p>
                </>
              )}
            </div>

            {/* 3. Ready & Stopped */}
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Ready &amp; Stopped
                </span>
                <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
              </div>
              {showLoading ? (
                <>
                  <Skeleton className="mt-3 h-7 w-16" />
                  <Skeleton className="mt-2 h-3.5 w-32" />
                </>
              ) : error ? (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-muted-foreground">—</div>
                  <p className="mt-1 text-xs text-muted-foreground">Unavailable</p>
                </>
              ) : (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                    {metrics.readyCount}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {metrics.stoppedCount} stopped · {metrics.failedCount} failed
                  </p>
                </>
              )}
            </div>

            {/* 4. YouTube Destination */}
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  YouTube Destination
                </span>
                <Youtube
                  className={`h-4 w-4 ${
                    !showLoading && hasStreamKey ? "text-emerald-400" : "text-muted-foreground"
                  }`}
                />
              </div>
              {showLoading ? (
                <>
                  <Skeleton className="mt-3 h-7 w-28" />
                  <Skeleton className="mt-2 h-3.5 w-32" />
                </>
              ) : error ? (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-muted-foreground">—</div>
                  <p className="mt-1 text-xs text-muted-foreground">Unavailable</p>
                </>
              ) : hasStreamKey ? (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-emerald-400">
                    Connected
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {youtubeHandle ? `${youtubeHandle} · ` : ""}
                    <Link href="/profile" className="text-primary hover:underline">
                      Manage key
                    </Link>
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-2.5 font-mono text-2xl font-semibold text-amber-400">
                    Setup Needed
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <Link
                      href="/profile"
                      className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                    >
                      Configure stream key
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Quick Actions */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Quick Actions</CardTitle>
              <CardDescription>Jump directly to your LiveIt broadcast workflows.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild size="sm">
                <Link href="/video-library">
                  <Library className="mr-2 h-4 w-4" />
                  Open Video Library
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="bg-transparent">
                <Link href="/profile">
                  <KeyRound className="mr-2 h-4 w-4" />
                  Configure YouTube Key
                </Link>
              </Button>
            </CardContent>
          </Card>

          {/* Your Videos & Broadcasts */}
          <Card className="border-border bg-card">
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle className="text-base">Your Videos &amp; Broadcasts</CardTitle>
                <CardDescription>
                  Uploaded videos and broadcast status synced from your library.
                </CardDescription>
              </div>
              {!showLoading && !error && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 bg-transparent"
                  onClick={() => void loadDashboardData()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Refresh</span>
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {showLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full rounded-lg" />
                  ))}
                </div>
              ) : error ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-rose-500/30 bg-rose-500/5 px-6 py-10 text-center">
                  <AlertCircle className="h-6 w-6 text-rose-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">Unable to load videos</p>
                    <p className="text-xs text-muted-foreground">{error}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-1 gap-1.5 bg-transparent"
                    onClick={() => void loadDashboardData()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </Button>
                </div>
              ) : videos.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-6 py-12 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
                    <Upload className="h-5 w-5" />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    No videos yet — upload your first video in Video Library
                  </p>
                  <Button asChild size="sm" className="mt-1">
                    <Link href="/video-library">
                      <Library className="mr-2 h-4 w-4" />
                      Open Video Library
                    </Link>
                  </Button>
                </div>
              ) : (
                <Tabs defaultValue="all" className="w-full space-y-4">
                  <TabsList className="grid w-full grid-cols-5 border border-border bg-background">
                    <TabsTrigger value="all" className="text-xs sm:text-sm">
                      All ({metrics.total})
                    </TabsTrigger>
                    <TabsTrigger value="streaming" className="text-xs sm:text-sm">
                      Live ({metrics.liveCount})
                    </TabsTrigger>
                    <TabsTrigger value="active" className="text-xs sm:text-sm">
                      Ready ({metrics.readyCount})
                    </TabsTrigger>
                    <TabsTrigger value="stopped" className="text-xs sm:text-sm">
                      Stopped ({metrics.stoppedCount})
                    </TabsTrigger>
                    <TabsTrigger value="failed" className="text-xs sm:text-sm">
                      Failed ({metrics.failedCount})
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="all" className="space-y-3">
                    {renderVideoRows(videos, "No videos in your library.")}
                  </TabsContent>
                  <TabsContent value="streaming" className="space-y-3">
                    {renderVideoRows(metrics.liveVideos, "No broadcasts are currently live.")}
                  </TabsContent>
                  <TabsContent value="active" className="space-y-3">
                    {renderVideoRows(metrics.readyVideos, "No videos ready to stream.")}
                  </TabsContent>
                  <TabsContent value="stopped" className="space-y-3">
                    {renderVideoRows(metrics.stoppedVideos, "No stopped broadcasts.")}
                  </TabsContent>
                  <TabsContent value="failed" className="space-y-3">
                    {renderVideoRows(metrics.failedVideos, "No failed broadcasts.")}
                  </TabsContent>
                </Tabs>
              )}
            </CardContent>
          </Card>
        </div>
      </AppShell>
    </AuthGuard>
  )
}
