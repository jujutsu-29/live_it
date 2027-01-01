"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, Loader2, ScanSearch, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

interface PreviewVideo {
  id: string
  title: string
}

interface Preview {
  previewUrl: string
  title: string
  duration: number | null
  size: string | null
}

interface ProbeReport {
  durationSec: number
  sizeBytes: number
  width: number | null
  height: number | null
  fps: number | null
  videoCodec: string | null
  audioCodec: string | null
  bitrateKbps: number | null
  streamReady: boolean
  issues: string[]
}

function fmt(sec: number | null) {
  if (!sec) return "—"
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`
}

export function VideoPreviewDialog({
  video,
  onOpenChange,
}: {
  video: PreviewVideo | null
  onOpenChange: (open: boolean) => void
}) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [probing, setProbing] = useState(false)
  const [report, setReport] = useState<ProbeReport | null>(null)
  const [probeError, setProbeError] = useState<string | null>(null)

  useEffect(() => {
    setPreview(null)
    setError(null)
    setReport(null)
    setProbeError(null)
    if (!video) return
    let cancelled = false
    setLoading(true)
    fetch(`/api/videos/${video.id}/preview`)
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw new Error(data?.error || "Preview unavailable")
        if (!cancelled) setPreview(data)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [video])

  const inspect = async () => {
    if (!video) return
    setProbing(true)
    setProbeError(null)
    try {
      const r = await fetch(`/api/videos/${video.id}/probe`, { method: "POST" })
      const data = await r.json()
      if (!r.ok) throw new Error(data?.error || "Probe failed")
      setReport(data)
    } catch (e) {
      setProbeError(e instanceof Error ? e.message : "Probe failed")
    } finally {
      setProbing(false)
    }
  }

  const duration = report?.durationSec ?? preview?.duration ?? null
  const size = preview?.size

  return (
    <Dialog open={Boolean(video)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl border-border bg-zinc-950 text-foreground">
        <DialogHeader>
          <DialogTitle className="truncate">{video?.title}</DialogTitle>
          <DialogDescription>Preview your video and check it is ready to stream.</DialogDescription>
        </DialogHeader>

        <div className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-black">
          {loading && (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          )}
          {error && <div className="flex h-full items-center justify-center text-sm text-destructive">{error}</div>}
          {preview && (
            <video key={preview.previewUrl} src={preview.previewUrl} controls playsInline preload="metadata" className="h-full w-full" />
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Duration</dt><dd>{fmt(duration)}</dd></div>
          <div><dt className="text-muted-foreground">Size</dt><dd>{size || "—"}</dd></div>
          <div><dt className="text-muted-foreground">Resolution</dt><dd>{report?.width ? `${report.width}×${report.height}` : "—"}</dd></div>
          <div><dt className="text-muted-foreground">FPS</dt><dd>{report?.fps ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">Video</dt><dd>{report?.videoCodec ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">Audio</dt><dd>{report?.audioCodec ?? "—"}</dd></div>
          <div><dt className="text-muted-foreground">Bitrate</dt><dd>{report?.bitrateKbps ? `${report.bitrateKbps} kbps` : "—"}</dd></div>
        </dl>

        {report && (
          <div
            className={
              "rounded-md border p-3 text-sm " +
              (report.streamReady ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10")
            }
          >
            <div className="flex items-center gap-2 font-medium">
              {report.streamReady ? (
                <><CheckCircle2 className="h-4 w-4 text-emerald-400" /> Ready to stream</>
              ) : (
                <><TriangleAlert className="h-4 w-4 text-amber-400" /> Not stream-ready</>
              )}
            </div>
            {report.issues.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                {report.issues.map((i) => <li key={i}>{i}</li>)}
              </ul>
            )}
          </div>
        )}
        {probeError && <p className="text-sm text-destructive">{probeError}</p>}

        <div className="flex justify-end">
          <Button variant="outline" onClick={() => void inspect()} disabled={probing || !video}>
            {probing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ScanSearch className="mr-2 h-4 w-4" />}
            {probing ? "Inspecting…" : "Inspect Stream Readiness"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
