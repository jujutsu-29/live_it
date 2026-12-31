"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  Calendar,
  CircleDot,
  Clock,
  Eye,
  Film,
  HardDrive,
  Library,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Square,
  Video,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { VideoPreviewDialog } from "@/components/video-preview-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface SavedRecording {
  id: string
  title: string
  description: string | null
  s3Key: string | null
  duration: number | null
  size: string | null
  status: "active" | "deleted" | "streaming" | "stopped" | "failed"
  addedDate: string
}

interface SourceVideo {
  id: string
  title: string
  status: string
  duration: number | null
}

interface RecordingStatus {
  isRecording: boolean
  startedAt: string | null
  videoId: string | null
  title: string | null
}

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "—"
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  }
  return `${m}:${String(s).padStart(2, "0")}`
}

function parseBytes(size: string | null | undefined): number {
  if (!size) return 0
  const numeric = Number(size)
  if (Number.isFinite(numeric) && numeric > 0) return numeric
  return 0
}

function formatBytes(size: string | null | undefined): string {
  if (!size) return "—"
  const bytes = Number(size)
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return size
  }
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)
}

export default function RecordingsPage() {
  const { toast } = useToast()
  const [recordings, setRecordings] = useState<SavedRecording[]>([])
  const [videos, setVideos] = useState<SourceVideo[]>([])
  const [status, setStatus] = useState<RecordingStatus>({
    isRecording: false,
    startedAt: null,
    videoId: null,
    title: null,
  })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [selectedVideoId, setSelectedVideoId] = useState<string>("")
  const [customTitle, setCustomTitle] = useState("")
  const [stopTitle, setStopTitle] = useState("")
  const [elapsedSec, setElapsedSec] = useState(0)
  const [previewVideo, setPreviewVideo] = useState<{
    id: string
    title: string
  } | null>(null)

  const loadRecordings = useCallback(async () => {
    try {
      const res = await fetch("/api/recordings", { cache: "no-store" })
      if (!res.ok) return
      const data = await res.json()
      setRecordings(Array.isArray(data.recordings) ? data.recordings : [])
      const nextVideos: SourceVideo[] = Array.isArray(data.videos) ? data.videos : []
      setVideos(nextVideos)
      setSelectedVideoId((prev) => {
        if (prev && nextVideos.some((v) => v.id === prev)) return prev
        const streaming = nextVideos.find((v) => v.status === "streaming")
        return streaming?.id ?? nextVideos[0]?.id ?? ""
      })
      if (data.status) {
        setStatus(data.status)
      }
    } catch {
      // Keep last known state on transient network errors.
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadRecordings()
    const poll = setInterval(() => void loadRecordings(), 5000)
    return () => clearInterval(poll)
  }, [loadRecordings])

  useEffect(() => {
    if (!status.isRecording || !status.startedAt) {
      setElapsedSec(0)
      return
    }
    const startMs = new Date(status.startedAt).getTime()
    const update = () => {
      if (Number.isFinite(startMs)) {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)))
      }
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [status.isRecording, status.startedAt])

  const totalBytes = useMemo(
    () => recordings.reduce((sum, rec) => sum + parseBytes(rec.size), 0),
    [recordings],
  )

  const activeSourceVideo = useMemo(
    () => videos.find((v) => v.id === status.videoId) ?? null,
    [videos, status.videoId],
  )

  const handleStart = async () => {
    if (!selectedVideoId) {
      toast({
        title: "Select a broadcast source",
        description: "Choose a video from your library to record.",
        variant: "destructive",
      })
      return
    }
    setBusy(true)
    try {
      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "start",
          videoId: selectedVideoId,
          title: customTitle.trim() || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({
          title: "Could not start recording",
          description: data.error || "Worker rejected the recording request.",
          variant: "destructive",
        })
        return
      }
      setCustomTitle("")
      setStopTitle("")
      toast({
        title: "Recording started",
        description: "Your broadcast is now being captured to MP4.",
      })
      await loadRecordings()
    } finally {
      setBusy(false)
    }
  }

  const handleStop = async () => {
    setBusy(true)
    try {
      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "stop",
          title: stopTitle.trim() || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({
          title: "Could not stop recording",
          description: data.error || "Failed to finalize recording.",
          variant: "destructive",
        })
        return
      }
      setStopTitle("")
      toast({
        title: "Recording saved to Video Library",
        description: data.recording?.title
          ? `"${data.recording.title}" is ready to preview or re-stream.`
          : "Your recording is ready to reuse in future 24/7 streams.",
      })
      await loadRecordings()
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthGuard>
      <AppShell
        title="Recordings"
        description="Capture live broadcasts as reusable MP4 assets in your Video Library"
        liveStatus={{
          isLive: status.isRecording,
          label: status.isRecording ? "Recording broadcast" : "Recorder standby",
        }}
        headerActions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadRecordings()}
              className="h-8 gap-1.5 border-border bg-transparent text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button asChild size="sm" variant="secondary" className="h-8 gap-1.5 text-xs">
              <Link href="/video-library">
                <Library className="h-3.5 w-3.5" />
                Video Library
              </Link>
            </Button>
          </div>
        }
      >
        <div className="space-y-6">
          {/* Active Recording Status Banner */}
          {status.isRecording ? (
            <section className="relative overflow-hidden rounded-xl border border-red-500/40 bg-gradient-to-r from-red-950/50 via-zinc-950 to-zinc-950 p-5 shadow-lg">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-2 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-red-400">
                      <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                      REC
                    </span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-red-300">
                      {formatDuration(elapsedSec)}
                    </span>
                    {status.startedAt && (
                      <span className="text-xs text-zinc-400">
                        Started {formatDate(status.startedAt)}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-zinc-100">
                    {status.title || activeSourceVideo?.title || "Active Broadcast Recording"}
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Capturing stream to fast-start MP4. Stop anytime to finalize and publish directly into your Video Library.
                  </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    value={stopTitle}
                    onChange={(e) => setStopTitle(e.target.value)}
                    placeholder="Optional final title…"
                    className="h-9 w-full border-zinc-800 bg-zinc-900/80 text-sm text-zinc-100 sm:w-56"
                    disabled={busy}
                  />
                  <Button
                    variant="destructive"
                    onClick={() => void handleStop()}
                    disabled={busy}
                    className="h-9 shrink-0 gap-2"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Square className="h-3.5 w-3.5 fill-current" />
                    )}
                    Stop &amp; Save Recording
                  </Button>
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-border bg-card/60 p-5 backdrop-blur-sm">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CircleDot className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-semibold text-foreground">
                      Record a Broadcast
                    </h2>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Capture any active or ready library video into a fast-start MP4 recording that automatically appears in your Video Library.
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <Select
                    value={selectedVideoId}
                    onValueChange={setSelectedVideoId}
                    disabled={busy || videos.length === 0}
                  >
                    <SelectTrigger className="h-9 w-full border-border bg-zinc-950/70 sm:w-64">
                      <SelectValue
                        placeholder={
                          videos.length === 0
                            ? "Upload a video first"
                            : "Select source video"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {videos.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          <span className="flex items-center gap-2">
                            {v.status === "streaming" && (
                              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                            )}
                            <span className="truncate">{v.title}</span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Input
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Recording title (optional)"
                    className="h-9 w-full border-border bg-zinc-950/70 text-sm sm:w-52"
                    disabled={busy || videos.length === 0}
                  />

                  <Button
                    onClick={() => void handleStart()}
                    disabled={busy || !selectedVideoId}
                    className="h-9 shrink-0 gap-2"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Radio className="h-4 w-4" />
                    )}
                    Start Recording
                  </Button>
                </div>
              </div>
            </section>
          )}

          {/* KPI Summary Strip */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card/50 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Saved Recordings</span>
                <Film className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {loading ? "—" : recordings.length}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Reusable in 24/7 streams &amp; playlists
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card/50 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Archive Storage</span>
                <HardDrive className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
                {loading ? "—" : totalBytes > 0 ? formatBytes(String(totalBytes)) : "0 MB"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Fast-start MP4 files stored in S3
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card/50 p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Recorder Status</span>
                <Video className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-2 flex items-center gap-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full",
                    status.isRecording
                      ? "bg-red-500 animate-pulse"
                      : "bg-emerald-500",
                  )}
                />
                {status.isRecording ? "RECORDING" : "STANDBY"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {status.isRecording
                  ? `Elapsed ${formatDuration(elapsedSec)}`
                  : "Ready to capture next broadcast"}
              </p>
            </div>
          </div>

          {/* Saved Recordings List */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Saved Broadcast Recordings
                </h3>
                <p className="text-xs text-muted-foreground">
                  Every saved recording is also indexed in your Video Library for 1-click re-streaming.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="space-y-3 rounded-xl border border-border bg-card/50 p-4"
                  >
                    <Skeleton className="h-5 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                    <div className="flex gap-2 pt-2">
                      <Skeleton className="h-8 w-24" />
                      <Skeleton className="h-8 w-36" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recordings.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/30 px-6 py-14 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-secondary/60 text-muted-foreground">
                  <Film className="h-6 w-6" />
                </div>
                <h4 className="text-sm font-semibold text-foreground">
                  No broadcast recordings yet
                </h4>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">
                  Start a recording above to capture a broadcast into a reusable MP4 file. Saved recordings appear here and in your Video Library automatically.
                </p>
                <Button asChild variant="outline" size="sm" className="mt-4 gap-1.5">
                  <Link href="/video-library">
                    <Library className="h-3.5 w-3.5" />
                    Open in Video Library
                  </Link>
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {recordings.map((rec) => (
                  <article
                    key={rec.id}
                    className="group flex flex-col justify-between rounded-xl border border-border bg-card/60 p-4 transition-colors hover:border-border/90 hover:bg-card"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate text-sm font-semibold text-foreground">
                            {rec.title}
                          </h4>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Calendar className="h-3.5 w-3.5 shrink-0" />
                            <span>{formatDate(rec.addedDate)}</span>
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className={cn(
                            "shrink-0 font-mono text-[10px] uppercase tracking-wider",
                            rec.status === "streaming"
                              ? "border-red-500/40 bg-red-500/15 text-red-400"
                              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
                          )}
                        >
                          {rec.status === "streaming" ? "ON AIR" : "READY"}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-border/60 bg-zinc-950/60 p-2.5 font-mono text-xs">
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                          <Clock className="h-3.5 w-3.5 text-primary/80" />
                          <span className="text-foreground">
                            {formatDuration(rec.duration)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                          <HardDrive className="h-3.5 w-3.5 text-emerald-400/80" />
                          <span className="text-foreground">
                            {formatBytes(rec.size)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 flex-1 gap-1.5 text-xs"
                        onClick={() =>
                          setPreviewVideo({ id: rec.id, title: rec.title })
                        }
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview
                      </Button>
                      <Button
                        asChild
                        size="sm"
                        className="h-8 flex-1 gap-1.5 text-xs"
                      >
                        <Link href="/video-library">
                          <Play className="h-3.5 w-3.5" />
                          Open in Video Library
                        </Link>
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <VideoPreviewDialog
          video={previewVideo}
          onOpenChange={(open) => {
            if (!open) setPreviewVideo(null)
          }}
        />
      </AppShell>
    </AuthGuard>
  )
}
