"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import axios from "axios"
import {
  AlertCircle,
  Clock,
  Download,
  Film,
  Grid3X3,
  KeyRound,
  Layers,
  Library,
  List,
  Play,
  Radio,
  Search,
  Square,
  Trash2,
  Upload,
  X,
  Youtube,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { VideoUploadDialog } from "@/components/video-upload-dialog"
import { VideoPreviewDialog } from "@/components/video-preview-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useToast } from "@/hooks/use-toast"
import { fetchVideos } from "@/lib/actions/videos"
import { getOwnStreamSettings } from "@/lib/actions/user"
import { features } from "@/lib/features"
import { cn } from "@/lib/utils"

interface UploadedVideo {
  title: string
  id: string
  url: string | null
  description: string | null
  addedDate: Date | string
  thumbnail: string | null
  status: "active" | "deleted" | "streaming" | "stopped" | "failed"
  duration: number | null
  size?: string | null
  live_startedAt?: Date | string | null
}

interface VideoLibraryClientProps {
  s3BucketName: string
  s3Region: string
}

type FilterStatus = "all" | "active" | "streaming" | "stopped" | "failed"
type ViewMode = "grid" | "list"

const STATUS_TABS: { value: FilterStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Ready" },
  { value: "streaming", label: "Live" },
  { value: "stopped", label: "Stopped" },
  { value: "failed", label: "Failed" },
]

function formatDuration(seconds: number) {
  if (!seconds || seconds <= 0) return "—"
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
  }
  return `${minutes}:${secs.toString().padStart(2, "0")}`
}

const PREPARING_WINDOW_MS = 25_000

function getStatusBadgeMeta(
  status: UploadedVideo["status"],
  isLive: boolean,
  isPreparing = false,
) {
  if (isLive || status === "streaming") {
    if (isPreparing) {
      return {
        label: "PREPARING",
        className:
          "border-amber-500/40 bg-amber-500/20 text-amber-300 backdrop-blur-md",
        dotClass: "bg-amber-400 animate-pulse",
      }
    }
    return {
      label: "ON AIR",
      className:
        "border-primary/50 bg-primary/20 text-primary backdrop-blur-md",
      dotClass: "bg-primary animate-live-pulse",
    }
  }
  switch (status) {
    case "active":
      return {
        label: "Ready",
        className:
          "border-emerald-500/30 bg-emerald-500/15 text-emerald-400 backdrop-blur-md",
        dotClass: "bg-emerald-400",
      }
    case "stopped":
      return {
        label: "Stopped",
        className:
          "border-amber-500/30 bg-amber-500/15 text-amber-400 backdrop-blur-md",
        dotClass: "bg-amber-400",
      }
    case "failed":
      return {
        label: "Failed",
        className:
          "border-rose-500/30 bg-rose-500/15 text-rose-400 backdrop-blur-md",
        dotClass: "bg-rose-400",
      }
    default:
      return {
        label: status,
        className: "border-border bg-secondary/80 text-muted-foreground",
        dotClass: "bg-muted-foreground",
      }
  }
}

export default function VideoLibraryPage({ s3BucketName, s3Region }: VideoLibraryClientProps) {
  const { toast } = useToast()
  const router = useRouter()
  const { data: session, status } = useSession()
  const user = session?.user
  const userId = user?.id

  const [searchQuery, setSearchQuery] = useState("")
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all")
  const [viewMode, setViewMode] = useState<ViewMode>("grid")
  const [streamKey, setStreamKey] = useState(false)
  const [youtubeConnected, setYoutubeConnected] = useState(false)
  const [activeDestinations, setActiveDestinations] = useState<
    Array<{ id: string; platform: string; label: string; isEnabled: boolean }>
  >([])
  const [hasSavedDestinations, setHasSavedDestinations] = useState(false)
  const [youtubePrivacy, setYoutubePrivacy] = useState<"" | "public" | "unlisted" | "private">("")
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false)
  const [isKeyLoading, setIsKeyLoading] = useState(true)
  const [isVideosLoading, setIsVideosLoading] = useState(true)
  const [videos, setVideos] = useState<UploadedVideo[]>([])
  const [failedThumbnails, setFailedThumbnails] = useState<Record<string, boolean>>({})
  const [deleteTarget, setDeleteTarget] = useState<UploadedVideo | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [previewTarget, setPreviewTarget] = useState<UploadedVideo | null>(null)
  const [loadingStreamId, setLoadingStreamId] = useState<string | null>(null)
  const [overlayPresets, setOverlayPresets] = useState<
    Array<{ id: string; name: string; isDefault: boolean }>
  >([])
  const [selectedOverlayPresetId, setSelectedOverlayPresetId] = useState<string>("")
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [liveStreams, setLiveStreams] = useState<
    Record<
      string,
      {
        youtubeUrl: string
        streamId: string
        startedAt: string
      }
    >
  >({})

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/signin")
    }
  }, [status, router])

  useEffect(() => {
    if (!userId || !features.overlays) return
    let cancelled = false
    fetch("/api/overlays")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.presets)) return
        setOverlayPresets(
          data.presets.map((p: { id: string; name: string; isDefault: boolean }) => ({
            id: p.id,
            name: p.name,
            isDefault: Boolean(p.isDefault),
          })),
        )
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setIsKeyLoading(true)

    const refreshDestinations = async () => {
      if (!features.destinations) return
      try {
        const destData = await fetch("/api/destinations", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
        if (!cancelled && destData && Array.isArray(destData.destinations)) {
          const allDestinations = destData.destinations as Array<{
            id: string
            platform: string
            label: string
            isEnabled: boolean
          }>
          setHasSavedDestinations(allDestinations.length > 0)
          setActiveDestinations(allDestinations.filter((d) => d.isEnabled === true))
        }
      } catch {
        // Keep existing state on transient network error
      }
    }

    const loadKey = async () => {
      try {
        const [res, destData] = await Promise.all([
          getOwnStreamSettings(),
          features.destinations
            ? fetch("/api/destinations", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
            : Promise.resolve(null),
        ])
        if (!cancelled) {
          setStreamKey(res.hasKey)
          setYoutubeConnected(res.youtubeConnected)
          if (features.destinations && destData && Array.isArray(destData.destinations)) {
            const allDestinations = destData.destinations as Array<{
              id: string
              platform: string
              label: string
              isEnabled: boolean
            }>
            setHasSavedDestinations(allDestinations.length > 0)
            setActiveDestinations(allDestinations.filter((d) => d.isEnabled === true))
          } else {
            setHasSavedDestinations(false)
            setActiveDestinations([])
          }
        }
      } catch {
        if (!cancelled) {
          setStreamKey(false)
          setYoutubeConnected(false)
          setHasSavedDestinations(false)
          setActiveDestinations([])
        }
      } finally {
        if (!cancelled) {
          setIsKeyLoading(false)
        }
      }
    }

    void loadKey()

    const handleFocus = () => {
      void refreshDestinations()
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshDestinations()
      }
    }
    window.addEventListener("focus", handleFocus)
    document.addEventListener("visibilitychange", handleVisibility)

    return () => {
      cancelled = true
      window.removeEventListener("focus", handleFocus)
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setIsVideosLoading(true)

    const load = async () => {
      try {
        const result = await fetchVideos(userId)
        if (!cancelled) {
          setVideos(result)
        }
      } catch {
        if (!cancelled) {
          toast({
            title: "Unable to load library",
            description: "Please refresh the page to try again.",
            variant: "destructive",
          })
        }
      } finally {
        if (!cancelled) {
          setIsVideosLoading(false)
        }
      }
    }

    void load()
    const poll = setInterval(() => { if (!cancelled) void fetchVideos(userId).then(result => {if (!cancelled) setVideos(result)}).catch(()=>{}) }, 5000)
    return () => {
      cancelled = true
      clearInterval(poll)
    }
  }, [userId, toast])

  useEffect(() => {
    const streamingVideo = videos.find((v) => v.status === "streaming")
    if (streamingVideo) {
      setLiveStreams({
        [streamingVideo.id]: {
          youtubeUrl: "#",
          streamId: "active-on-load",
          startedAt: streamingVideo.live_startedAt
            ? new Date(streamingVideo.live_startedAt).toISOString()
            : new Date().toISOString(),
        },
      })
    } else {
      setLiveStreams({})
    }
  }, [videos])

  const isAnyStreamLive = Object.keys(liveStreams).length > 0
  const activeLiveVideo = useMemo(
    () => videos.find((v) => Boolean(liveStreams[v.id]) || v.status === "streaming"),
    [videos, liveStreams],
  )
  const activeLiveStartedAtMs = useMemo(() => {
    if (!activeLiveVideo) return null
    const raw = liveStreams[activeLiveVideo.id]?.startedAt ?? activeLiveVideo.live_startedAt
    if (!raw) return null
    const parsed = new Date(raw).getTime()
    return Number.isNaN(parsed) ? null : parsed
  }, [activeLiveVideo, liveStreams])
  const isPreparingStream =
    isAnyStreamLive &&
    activeLiveStartedAtMs !== null &&
    nowMs - activeLiveStartedAtMs < PREPARING_WINDOW_MS

  useEffect(() => {
    if (!isAnyStreamLive || !isPreparingStream) return
    setNowMs(Date.now())
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 2000)
    return () => clearInterval(timer)
  }, [isAnyStreamLive, isPreparingStream])

  const counts = useMemo(() => {
    return {
      all: videos.length,
      active: videos.filter((v) => v.status === "active").length,
      streaming: videos.filter((v) => Boolean(liveStreams[v.id]) || v.status === "streaming").length,
      stopped: videos.filter((v) => v.status === "stopped").length,
      failed: videos.filter((v) => v.status === "failed").length,
    }
  }, [videos, liveStreams])

  const totalDuration = useMemo(
    () => videos.reduce((acc, v) => acc + (v.duration || 0), 0),
    [videos],
  )

  const filteredVideos = useMemo(() => {
    return videos.filter((video) => {
      const matchesSearch = video.title?.toLowerCase().includes(searchQuery.toLowerCase())
      const isLive = Boolean(liveStreams[video.id]) || video.status === "streaming"
      const matchesFilter =
        filterStatus === "all" ||
        (filterStatus === "streaming" ? isLive : video.status === filterStatus)
      return matchesSearch && matchesFilter
    })
  }, [videos, searchQuery, filterStatus, liveStreams])

  const handleUploadSuccess = (newVideo: UploadedVideo) => {
    const titleForToast = newVideo.title || "Untitled Video"
    setVideos((prev) => [newVideo, ...prev])
    toast({
      title: "Video Added",
      description: `${titleForToast} has been added to your library and is ready to broadcast.`,
    })
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      await axios.post("/api/delete-video", { id: deleteTarget.id })
      setVideos((prev) => prev.filter((video) => video.id !== deleteTarget.id))
      toast({
        title: "Video Deleted",
        description: `"${deleteTarget.title}" has been removed from your library.`,
      })
      setDeleteTarget(null)
    } catch (error) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.error === "string"
          ? error.response.data.error
          : "Could not delete the video right now. Please try again."
      toast({
        title: "Delete Failed",
        description: message,
        variant: "destructive",
      })
    } finally {
      setIsDeleting(false)
    }
  }

  const handleDownload = (video: UploadedVideo) => {
    toast({
      title: "Download Started",
      description: `Preparing ${video.title}…`,
    })
  }

  const isYoutubeDestinationActive =
    features.destinations && hasSavedDestinations
      ? activeDestinations.some((d) => d.platform === "youtube")
      : youtubeConnected

  const canGoLive = streamKey || activeDestinations.length > 0

  const handleStartStream = async (video: UploadedVideo) => {
    try {
      setLoadingStreamId(video.id)

      if (!canGoLive) {
        toast({
          title: "No Destination Configured",
          description: "Please enable a destination or add your stream key in Destinations & Profile.",
          variant: "destructive",
        })
        return
      }

      const { data } = await axios.post("/api/worker/start-stream", {
        id: video.id,
        ...(features.overlays && selectedOverlayPresetId
          ? { overlayPresetId: selectedOverlayPresetId }
          : {}),
        ...(youtubeConnected && isYoutubeDestinationActive && youtubePrivacy
          ? { privacyStatus: youtubePrivacy, broadcastTitle: video.title }
          : {}),
      })

      if (!data || data.error) throw new Error(data?.error || "Failed to start stream")

      // Refresh persisted status from server
      setVideos(await fetchVideos(userId!))
      const destinationSuffix =
        Array.isArray(data.destinationLabels) && data.destinationLabels.length > 0
          ? data.destinationLabels.join(", ")
          : null

      toast({
        title: "Broadcast Queued",
        description: data.youtubeBroadcast?.watchUrl
          ? `"${video.title}" is queued (${data.youtubeBroadcast.privacyStatus}).`
          : destinationSuffix
            ? `"${video.title}" is queued for ${destinationSuffix}.`
            : `"${video.title}" is queued.`,
      })
    } catch (error) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.error === "string"
          ? error.response.data.error
          : "Please verify your broadcast destination or stream key and try again."
      toast({
        title: "Unable to start stream",
        description: message,
        variant: "destructive",
      })
    } finally {
      setLoadingStreamId(null)
    }
  }

  const handleStopStream = async (video: UploadedVideo) => {
    try {
      setLoadingStreamId(video.id)
      const { data } = await axios.post("/api/worker/stop-stream", { id: video.id })

      if (data?.error) throw new Error(data.error)

      setLiveStreams((prev) => {
        const next = { ...prev }
        delete next[video.id]
        return next
      })

      setVideos((prevVideos) =>
        prevVideos.map((v) => (v.id === video.id ? { ...v, status: "stopped" } : v)),
      )

      toast({
        title: "Stream Stopped",
        description: `"${video.title}" broadcast has ended.`,
      })
    } catch (error) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.error === "string"
          ? error.response.data.error
          : "Please try again."
      toast({
        title: "Unable to stop stream",
        description: message,
        variant: "destructive",
      })
    } finally {
      setLoadingStreamId(null)
    }
  }

  const getThumbnailSrc = (video: UploadedVideo) => {
    if (!video.thumbnail || !s3BucketName || !s3Region || failedThumbnails[video.id]) {
      return null
    }
    return video.thumbnail.startsWith("https://") ? video.thumbnail : null
  }

  const hasFilters = searchQuery.trim().length > 0 || filterStatus !== "all"

  return (
    <AuthGuard>
      <AppShell
        title="Video Library"
        description="Upload pre-recorded assets and broadcast 24/7 to YouTube, Twitch, Kick, and custom RTMP destinations."
        liveStatus={{ isLive: isAnyStreamLive, label: activeLiveVideo?.title }}
        headerActions={
          <Button size="sm" onClick={() => setUploadDialogOpen(true)} className="h-8 gap-1.5">
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Upload Video</span>
            <span className="sm:hidden">Upload</span>
          </Button>
        }
      >
        <div className="space-y-6">
          {/* Broadcast Readiness / Active Live Banner */}
          {isKeyLoading ? (
            <Skeleton className="h-14 w-full rounded-xl" />
          ) : !canGoLive ? (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-foreground">
                    {features.destinations
                      ? "No active broadcast destination configured"
                      : "YouTube stream key not configured"}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {features.destinations
                      ? "Enable a destination or add your RTMP stream key before launching a live broadcast."
                      : "Add your encrypted YouTube RTMP stream key before launching a live broadcast."}
                  </p>
                </div>
              </div>
              <Button
                asChild
                size="sm"
                variant="outline"
                className="shrink-0 border-amber-500/40 bg-background/60 text-amber-300 hover:bg-amber-500/20 hover:text-amber-200"
              >
                <Link href={features.destinations ? "/destinations" : "/profile"}>
                  {features.destinations ? "Configure Destinations" : "Configure Stream Key"}
                </Link>
              </Button>
            </div>
          ) : isAnyStreamLive && activeLiveVideo ? (
            <div
              className={cn(
                "flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
                isPreparingStream
                  ? "border-amber-500/40 bg-amber-500/10"
                  : "border-primary/40 bg-primary/10",
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    isPreparingStream
                      ? "border-amber-500/40 bg-amber-500/20 text-amber-400"
                      : "border-primary/40 bg-primary/20 text-primary",
                  )}
                >
                  <Radio className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider",
                        isPreparingStream
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-primary/20 text-primary",
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          isPreparingStream
                            ? "bg-amber-400 animate-pulse"
                            : "bg-primary animate-live-pulse",
                        )}
                      />
                      {isPreparingStream ? "PREPARING" : "ON AIR"}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {isPreparingStream
                        ? activeDestinations.length === 1
                          ? `Syncing with ${activeDestinations[0].label}…`
                          : activeDestinations.length > 1
                            ? `Syncing with ${activeDestinations.length} channels…`
                            : "Syncing live broadcast…"
                        : `Started ${new Date(
                            liveStreams[activeLiveVideo.id]?.startedAt || Date.now(),
                          ).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
                    </span>
                  </div>
                  <p className="truncate text-sm font-medium text-foreground mt-0.5">
                    {activeLiveVideo.title}
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => void handleStopStream(activeLiveVideo)}
                disabled={loadingStreamId === activeLiveVideo.id}
                className="shrink-0"
              >
                <Square className="mr-1.5 h-3.5 w-3.5" />
                {loadingStreamId === activeLiveVideo.id ? "Stopping…" : "Stop Stream"}
              </Button>
            </div>
          ) : null}

          {/* Studio KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-border/80">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Total Assets
                </span>
                <Library className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                {isVideosLoading ? "—" : videos.length}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {Math.max(0, counts.all - counts.streaming)} ready to broadcast
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-border/80">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Broadcast Status
                </span>
                <Radio
                  className={cn(
                    "h-4 w-4",
                    isAnyStreamLive
                      ? isPreparingStream
                        ? "text-amber-400"
                        : "text-primary"
                      : "text-muted-foreground",
                  )}
                />
              </div>
              <div
                className={cn(
                  "mt-2.5 font-mono text-2xl font-semibold tracking-tight",
                  isAnyStreamLive
                    ? isPreparingStream
                      ? "text-amber-400"
                      : "text-primary"
                    : "text-foreground",
                )}
              >
                {isAnyStreamLive
                  ? isPreparingStream
                    ? "PREPARING"
                    : "ON AIR"
                  : "Standby"}
              </div>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {isPreparingStream
                  ? activeDestinations.length === 1
                    ? `Syncing with ${activeDestinations[0].label}…`
                    : activeDestinations.length > 1
                      ? `Syncing with ${activeDestinations.length} channels…`
                      : "Syncing live broadcast…"
                  : activeLiveVideo
                    ? activeLiveVideo.title
                    : "1 cloud channel available"}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-border/80">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Library Runtime
                </span>
                <Clock className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="mt-2.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                {isVideosLoading ? "—" : formatDuration(totalDuration)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {totalDuration > 0 ? "Combined video duration" : "Metadata pending ingestion"}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-border/80">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  {features.destinations && hasSavedDestinations
                    ? "Destinations"
                    : "YouTube RTMP"}
                </span>
                <KeyRound
                  className={cn(
                    "h-4 w-4",
                    canGoLive ? "text-emerald-400" : "text-amber-400",
                  )}
                />
              </div>
              <div
                className={cn(
                  "mt-2.5 font-mono text-2xl font-semibold",
                  isKeyLoading
                    ? "text-muted-foreground"
                    : canGoLive
                      ? "text-emerald-400"
                      : "text-amber-400",
                )}
              >
                {isKeyLoading
                  ? "—"
                  : features.destinations && hasSavedDestinations
                    ? activeDestinations.length > 0
                      ? `${activeDestinations.length} Active`
                      : "Setup"
                    : streamKey
                      ? "Connected"
                      : "Setup"}
              </div>
              <Link
                href={features.destinations && hasSavedDestinations ? "/destinations" : "/profile"}
                className="mt-1 inline-block text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {features.destinations && hasSavedDestinations
                  ? activeDestinations.length > 0
                    ? "Manage destinations"
                    : "Enable destination →"
                  : streamKey
                    ? "Manage stream key"
                    : "Add stream key →"}
              </Link>
            </div>
          </div>

          {/* Media Toolbar */}
          <div className="space-y-3">
            {/* Row 1: Search, Status Filters, and View Switch */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-sm">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Search videos by title…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 bg-card pl-9 pr-8"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 lg:justify-end">
                {/* Status Filter Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1">
                  {STATUS_TABS.map((tab) => {
                    const active = filterStatus === tab.value
                    const count = counts[tab.value]
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        onClick={() => setFilterStatus(tab.value)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                          active
                            ? "bg-secondary text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={cn(
                            "font-mono text-[10px] tabular-nums",
                            active ? "text-foreground/80" : "text-muted-foreground/70",
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* View Mode Switch */}
                <div className="flex shrink-0 items-center rounded-lg border border-border bg-card p-1">
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    aria-label="Grid view"
                    className={cn(
                      "rounded-md p-1.5 transition-colors",
                      viewMode === "grid"
                        ? "bg-secondary text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Grid3X3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("list")}
                    aria-label="List view"
                    className={cn(
                      "rounded-md p-1.5 transition-colors",
                      viewMode === "list"
                        ? "bg-secondary text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Row 2: Broadcast Controls (Active Destination, YouTube Privacy, Brand Kit Overlay) */}
            {((features.destinations && !isKeyLoading) ||
              (youtubeConnected && isYoutubeDestinationActive) ||
              (features.overlays && overlayPresets.length > 0)) && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-card/60 px-3 py-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Broadcast Settings
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {/* Active Destination Pill */}
                  {features.destinations && !isKeyLoading && (
                    <Link
                      href="/destinations"
                      title={
                        activeDestinations.length > 0
                          ? `Armed: ${activeDestinations.map((d) => d.label).join(", ")}`
                          : "Configure broadcast destinations"
                      }
                      className={cn(
                        "inline-flex h-9 max-w-[240px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors",
                        activeDestinations.length > 0
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15",
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 shrink-0 rounded-full",
                          activeDestinations.length > 0 ? "bg-emerald-400" : "bg-amber-400",
                        )}
                      />
                      <span className="truncate">
                        {activeDestinations.length === 0
                          ? "No Destination"
                          : activeDestinations.length === 1
                            ? activeDestinations[0].label
                            : `${activeDestinations.length} Channels Armed`}
                      </span>
                    </Link>
                  )}

                  {/* YouTube Privacy Selector (only when YouTube OAuth is connected and YouTube destination is active) */}
                  {youtubeConnected && isYoutubeDestinationActive && (
                    <Select
                      value={youtubePrivacy || "auto"}
                      onValueChange={(value) =>
                        setYoutubePrivacy(
                          value === "auto" ? "" : (value as "public" | "unlisted" | "private"),
                        )
                      }
                    >
                      <SelectTrigger
                        aria-label="YouTube Broadcast Privacy"
                        className="h-9 w-auto gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-none hover:bg-secondary/60 focus:ring-1 focus:ring-primary/40"
                      >
                        <Youtube className="h-3.5 w-3.5 shrink-0 text-red-400" />
                        <SelectValue placeholder="YouTube: Default" />
                      </SelectTrigger>
                      <SelectContent
                        align="end"
                        className="min-w-[180px] rounded-lg border border-border bg-card p-1 text-foreground shadow-xl"
                      >
                        <SelectItem
                          value="auto"
                          className="rounded-md px-2.5 py-2 text-xs focus:bg-secondary focus:text-foreground"
                        >
                          YouTube: Default
                        </SelectItem>
                        <SelectItem
                          value="public"
                          className="rounded-md px-2.5 py-2 text-xs focus:bg-secondary focus:text-foreground"
                        >
                          YouTube: Public
                        </SelectItem>
                        <SelectItem
                          value="unlisted"
                          className="rounded-md px-2.5 py-2 text-xs focus:bg-secondary focus:text-foreground"
                        >
                          YouTube: Unlisted
                        </SelectItem>
                        <SelectItem
                          value="private"
                          className="rounded-md px-2.5 py-2 text-xs focus:bg-secondary focus:text-foreground"
                        >
                          YouTube: Private
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  )}

                  {/* Brand Kit Overlay Selector */}
                  {features.overlays && overlayPresets.length > 0 && (
                    <Select
                      value={selectedOverlayPresetId || "none"}
                      onValueChange={(value) =>
                        setSelectedOverlayPresetId(value === "none" ? "" : value)
                      }
                    >
                      <SelectTrigger
                        aria-label="Brand Kit Overlay"
                        className="h-9 w-auto gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-none hover:bg-secondary/60 focus:ring-1 focus:ring-primary/40"
                      >
                        <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <SelectValue placeholder="Overlay: None" />
                      </SelectTrigger>
                      <SelectContent
                        align="end"
                        className="min-w-[180px] rounded-lg border border-border bg-card p-1 text-foreground shadow-xl"
                      >
                        <SelectItem
                          value="none"
                          className="rounded-md px-2.5 py-2 text-xs focus:bg-secondary focus:text-foreground"
                        >
                          Overlay: None
                        </SelectItem>
                        {overlayPresets.map((preset) => (
                          <SelectItem
                            key={preset.id}
                            value={preset.id}
                            className="rounded-md px-2.5 py-2 text-xs focus:bg-secondary focus:text-foreground"
                          >
                            {preset.name}
                            {preset.isDefault ? " (Default)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Videos Area */}
          {isVideosLoading ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="overflow-hidden rounded-xl border border-border bg-card">
                  <Skeleton className="aspect-video w-full rounded-none" />
                  <div className="space-y-3 p-4">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/3" />
                    <div className="flex gap-2 pt-2">
                      <Skeleton className="h-8 flex-1 rounded-md" />
                      <Skeleton className="h-8 w-8 rounded-md" />
                      <Skeleton className="h-8 w-8 rounded-md" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-secondary text-muted-foreground">
                {hasFilters ? (
                  <AlertCircle className="h-5 w-5" />
                ) : (
                  <Film className="h-5 w-5" />
                )}
              </div>
              <h3 className="text-base font-semibold text-foreground">
                {hasFilters ? "No matching videos" : "Your media library is empty"}
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
                {hasFilters
                  ? "No videos match your current search query or status filter."
                  : "Upload an MP4, WEBM, or MOV file to start broadcasting 24/7 to YouTube, Twitch, Kick, and more from the cloud."}
              </p>
              <div className="mt-6 flex items-center justify-center gap-3">
                {hasFilters ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("")
                      setFilterStatus("all")
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setUploadDialogOpen(true)}>
                    <Upload className="mr-2 h-4 w-4" />
                    Upload Your First Video
                  </Button>
                )}
              </div>
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {filteredVideos.map((video, index) => {
                const isLive = Boolean(liveStreams[video.id])
                const isPreparing = isLive && isPreparingStream
                const meta = getStatusBadgeMeta(video.status, isLive, isPreparing)
                const thumbSrc = getThumbnailSrc(video)
                const isRowLoading = loadingStreamId === video.id
                const cannotStart =
                  isKeyLoading || isAnyStreamLive || loadingStreamId !== null || !canGoLive

                return (
                  <article
                    key={video.id}
                    className={cn(
                      "group overflow-hidden rounded-xl border bg-card transition-colors duration-200 animate-stagger",
                      isLive
                        ? isPreparing
                          ? "border-amber-500/40 shadow-[0_0_0_1px_rgba(245,158,11,0.18)]"
                          : "border-primary/50 shadow-[0_0_0_1px_rgba(244,63,94,0.18)]"
                        : "border-border hover:border-border/80 hover:border-primary/30",
                    )}
                    style={{ animationDelay: `${Math.min(index * 40, 240)}ms` }}
                  >
                    {/* 16:9 Thumbnail Frame */}
                    <div role="button" tabIndex={0} aria-label={`Preview ${video.title}`} onClick={() => setPreviewTarget(video)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPreviewTarget(video) } }} className="relative aspect-video cursor-pointer overflow-hidden bg-zinc-950">
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={video.title}
                          onError={() =>
                            setFailedThumbnails((prev) => ({ ...prev, [video.id]: true }))
                          }
                          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 studio-grid text-muted-foreground/60">
                          <Film className="h-8 w-8" />
                          <span className="font-mono text-[10px] uppercase tracking-wider">
                            No preview
                          </span>
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

                      <Badge
                        variant="outline"
                        className={cn(
                          "absolute left-2.5 top-2.5 gap-1.5 font-mono text-[10px] uppercase tracking-wider",
                          meta.className,
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)} />
                        {meta.label}
                      </Badge>

                      {video.duration && video.duration > 0 ? (
                        <span className="absolute bottom-2.5 right-2.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
                          {formatDuration(video.duration)}
                        </span>
                      ) : null}
                    </div>

                    {/* Card Details */}
                    <div className="p-4 space-y-3.5">
                      <div>
                        <h3 className="line-clamp-1 text-sm font-semibold text-foreground">
                          {video.title}
                        </h3>
                        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(video.addedDate).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                          {video.size && (
                            <span className="font-mono text-[11px]">{video.size}</span>
                          )}
                        </div>
                        {isPreparing && (
                          <p className="mt-1 text-[11px] font-medium text-amber-400">
                            {activeDestinations.length === 1
                              ? `Syncing with ${activeDestinations[0].label}…`
                              : activeDestinations.length > 1
                                ? `Syncing with ${activeDestinations.length} channels…`
                                : "Syncing live broadcast…"}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        {isLive ? (
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => void handleStopStream(video)}
                            disabled={isRowLoading}
                            className="flex-1 h-8 text-xs font-medium"
                          >
                            <Square className="mr-1.5 h-3.5 w-3.5" />
                            {isRowLoading ? "Stopping…" : "Stop Live"}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            onClick={() => void handleStartStream(video)}
                            disabled={cannotStart}
                            title={
                              !canGoLive
                                ? "Configure a destination or stream key first"
                                : isAnyStreamLive
                                  ? "Stop the active stream before starting another"
                                  : activeDestinations.length > 0
                                    ? `Start broadcast to ${activeDestinations.map((d) => d.label).join(", ")}`
                                    : "Start 24/7 multi-platform broadcast"
                            }
                            className="flex-1 h-8 text-xs font-medium"
                          >
                            <Play className="mr-1.5 h-3.5 w-3.5" />
                            {isRowLoading ? "Starting…" : "Go Live"}
                          </Button>
                        )}

                        {features.videoDownload && (
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() => handleDownload(video)}
                            className="h-8 w-8 shrink-0 bg-transparent text-muted-foreground hover:text-foreground"
                            aria-label={`Download ${video.title}`}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => setDeleteTarget(video)}
                          disabled={isLive}
                          className="h-8 w-8 shrink-0 bg-transparent text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                          aria-label={`Delete ${video.title}`}
                          title={isLive ? "Stop stream before deleting" : "Delete video"}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border">
              {filteredVideos.map((video) => {
                const isLive = Boolean(liveStreams[video.id])
                const isPreparing = isLive && isPreparingStream
                const meta = getStatusBadgeMeta(video.status, isLive, isPreparing)
                const thumbSrc = getThumbnailSrc(video)
                const isRowLoading = loadingStreamId === video.id
                const cannotStart =
                  isKeyLoading || isAnyStreamLive || loadingStreamId !== null || !canGoLive

                return (
                  <div
                    key={video.id}
                    className={cn(
                      "flex flex-col gap-3 p-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between",
                      isLive
                        ? isPreparing
                          ? "bg-amber-500/5"
                          : "bg-primary/5"
                        : "hover:bg-secondary/40",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div role="button" tabIndex={0} aria-label={`Preview ${video.title}`} onClick={() => setPreviewTarget(video)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPreviewTarget(video) } }} className="relative h-14 w-24 shrink-0 cursor-pointer overflow-hidden rounded-md border border-border bg-zinc-950">
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={video.title}
                            onError={() =>
                              setFailedThumbnails((prev) => ({ ...prev, [video.id]: true }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground/50">
                            <Film className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-foreground">
                            {video.title}
                          </h3>
                          <Badge
                            variant="outline"
                            className={cn(
                              "gap-1 font-mono text-[10px] uppercase tracking-wider",
                              meta.className,
                            )}
                          >
                            <span className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)} />
                            {meta.label}
                          </Badge>
                        </div>
                        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                          <span>
                            {new Date(video.addedDate).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                          <span className="font-mono text-[11px]">
                            {formatDuration(video.duration || 0)}
                          </span>
                          {video.size && (
                            <span className="font-mono text-[11px]">{video.size}</span>
                          )}
                          {isPreparing && (
                            <span className="font-medium text-amber-400">
                              {activeDestinations.length === 1
                                ? `Syncing with ${activeDestinations[0].label}…`
                                : activeDestinations.length > 1
                                  ? `Syncing with ${activeDestinations.length} channels…`
                                  : "Syncing live broadcast…"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isLive ? (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => void handleStopStream(video)}
                          disabled={isRowLoading}
                          className="h-8 text-xs"
                        >
                          <Square className="mr-1.5 h-3.5 w-3.5" />
                          {isRowLoading ? "Stopping…" : "Stop Live"}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => void handleStartStream(video)}
                          disabled={cannotStart}
                          className="h-8 text-xs"
                        >
                          <Play className="mr-1.5 h-3.5 w-3.5" />
                          {isRowLoading ? "Starting…" : "Go Live"}
                        </Button>
                      )}
                      {features.videoDownload && (
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => handleDownload(video)}
                          className="h-8 w-8 bg-transparent text-muted-foreground hover:text-foreground"
                          aria-label={`Download ${video.title}`}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setDeleteTarget(video)}
                        disabled={isLive}
                        className="h-8 w-8 bg-transparent text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Delete ${video.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Upload Dialog */}
        <VideoUploadDialog
          open={uploadDialogOpen}
          onOpenChange={setUploadDialogOpen}
          onUploadSuccess={handleUploadSuccess}
          userId={userId || ""}
        />

        <VideoPreviewDialog video={previewTarget} onOpenChange={(open) => !open && setPreviewTarget(null)} />

        {/* Delete Confirmation Dialog */}
        <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete video asset?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently remove{" "}
                <span className="font-medium text-foreground">
                  &ldquo;{deleteTarget?.title}&rdquo;
                </span>{" "}
                from your video library. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  void handleConfirmDelete()
                }}
                disabled={isDeleting}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                {isDeleting ? "Deleting…" : "Delete Video"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </AppShell>
    </AuthGuard>
  )
}
