"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Check,
  Copy,
  Download,
  FileText,
  Film,
  Loader2,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Subtitles,
} from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import type {
  HighlightClipCandidate,
  HighlightClipRecord,
  TranscriptSearchResult,
  VideoTranscriptRecord,
  YouTubeMetadataDraft,
} from "@/lib/ai/types"

interface LibraryVideo {
  id: string
  title: string
  duration?: number | null
  thumbnail?: string | null
  status?: string
}

function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

export function AiPostProdStudio() {
  const [videos, setVideos] = useState<LibraryVideo[]>([])
  const [loadingVideos, setLoadingVideos] = useState(true)
  const [selectedVideoId, setSelectedVideoId] = useState<string>("")

  const [transcript, setTranscript] = useState<VideoTranscriptRecord | null>(null)
  const [loadingTranscript, setLoadingTranscript] = useState(false)
  const [generatingTranscript, setGeneratingTranscript] = useState(false)

  const [searchQuery, setSearchQuery] = useState("")
  const [searchMatches, setSearchMatches] = useState<TranscriptSearchResult[] | null>(null)
  const [searching, setSearching] = useState(false)

  const [metadata, setMetadata] = useState<YouTubeMetadataDraft | null>(null)
  const [generatingMetadata, setGeneratingMetadata] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const [candidates, setCandidates] = useState<HighlightClipCandidate[]>([])
  const [clips, setClips] = useState<HighlightClipRecord[]>([])
  const [loadingHighlights, setLoadingHighlights] = useState(false)
  const [burnCaptions, setBurnCaptions] = useState(true)
  const [creatingClipKey, setCreatingClipKey] = useState<string | null>(null)

  const selectedVideo = useMemo(
    () => videos.find((v) => v.id === selectedVideoId) ?? null,
    [videos, selectedVideoId],
  )

  const loadVideos = useCallback(async () => {
    setLoadingVideos(true)
    try {
      const res = await fetch("/api/videos", { cache: "no-store" })
      if (!res.ok) throw new Error("Unable to load library videos")
      const data = await res.json()
      const list: LibraryVideo[] = Array.isArray(data) ? data : Array.isArray(data?.videos) ? data.videos : []
      setVideos(list)
      setSelectedVideoId((prev) => prev || list[0]?.id || "")
    } catch {
      toast.error("Could not load your video library.")
    } finally {
      setLoadingVideos(false)
    }
  }, [])

  const loadVideoWorkspace = useCallback(async (videoId: string) => {
    if (!videoId) return
    setLoadingTranscript(true)
    setLoadingHighlights(true)
    setSearchQuery("")
    setSearchMatches(null)
    setMetadata(null)

    try {
      const [transcriptRes, highlightsRes] = await Promise.all([
        fetch(`/api/videos/${encodeURIComponent(videoId)}/transcript`, { cache: "no-store" }),
        fetch(`/api/videos/${encodeURIComponent(videoId)}/highlights`, { cache: "no-store" }),
      ])

      if (transcriptRes.ok) {
        const data = await transcriptRes.json()
        setTranscript(data.transcript ?? null)
      } else {
        setTranscript(null)
      }

      if (highlightsRes.ok) {
        const data = await highlightsRes.json()
        setCandidates(Array.isArray(data.candidates) ? data.candidates : [])
        setClips(Array.isArray(data.clips) ? data.clips : [])
      } else {
        setCandidates([])
        setClips([])
      }
    } catch {
      toast.error("Failed to load captions and highlight suggestions.")
    } finally {
      setLoadingTranscript(false)
      setLoadingHighlights(false)
    }
  }, [])

  useEffect(() => {
    void loadVideos()
  }, [loadVideos])

  useEffect(() => {
    if (selectedVideoId) {
      void loadVideoWorkspace(selectedVideoId)
    }
  }, [selectedVideoId, loadVideoWorkspace])

  const handleGenerateTranscript = async () => {
    if (!selectedVideoId) return
    setGeneratingTranscript(true)
    try {
      const res = await fetch(`/api/videos/${encodeURIComponent(selectedVideoId)}/transcript`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate", language: "en" }),
      })
      if (!res.ok) throw new Error("Failed")
      const data = await res.json()
      setTranscript(data.transcript ?? null)
      setSearchMatches(null)
      toast.success("Transcript refreshed and ready for captions.")
      void loadVideoWorkspace(selectedVideoId)
    } catch {
      toast.error("Could not generate transcript right now.")
    } finally {
      setGeneratingTranscript(false)
    }
  }

  const handleSearchTranscript = async () => {
    if (!selectedVideoId) return
    const trimmed = searchQuery.trim()
    if (!trimmed) {
      setSearchMatches(null)
      return
    }
    setSearching(true)
    try {
      const res = await fetch(
        `/api/videos/${encodeURIComponent(selectedVideoId)}/transcript?q=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" },
      )
      if (!res.ok) throw new Error("Search failed")
      const data = await res.json()
      setSearchMatches(Array.isArray(data.matches) ? data.matches : [])
    } catch {
      toast.error("Transcript search failed.")
    } finally {
      setSearching(false)
    }
  }

  const handleDownloadCaptions = (format: "srt" | "vtt") => {
    if (!selectedVideoId) return
    const url = `/api/videos/${encodeURIComponent(selectedVideoId)}/transcript?format=${format}`
    window.open(url, "_blank", "noopener,noreferrer")
    toast.success(`Downloading ${format.toUpperCase()} caption file.`)
  }

  const handleGenerateMetadata = async () => {
    if (!selectedVideoId) return
    setGeneratingMetadata(true)
    try {
      const res = await fetch(`/api/videos/${encodeURIComponent(selectedVideoId)}/highlights`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "metadata" }),
      })
      if (!res.ok) throw new Error("Failed")
      const data = await res.json()
      setMetadata(data.metadata ?? null)
      toast.success("YouTube titles, description, and chapters generated.")
    } catch {
      toast.error("Could not generate YouTube metadata draft.")
    } finally {
      setGeneratingMetadata(false)
    }
  }

  const handleCreateClip = async (candidate: HighlightClipCandidate, index: number) => {
    if (!selectedVideoId) return
    const key = `${candidate.startSec}-${candidate.endSec}-${index}`
    setCreatingClipKey(key)
    try {
      const title = candidate.hook.slice(0, 80) || `${selectedVideo?.title ?? "Clip"} #${index + 1}`
      const res = await fetch(`/api/videos/${encodeURIComponent(selectedVideoId)}/highlights`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_clip",
          title,
          startSec: candidate.startSec,
          endSec: candidate.endSec,
          score: candidate.score,
          burnCaptions,
          reason: candidate.reason,
          transcriptSnippet: candidate.transcriptSnippet,
        }),
      })
      if (!res.ok) throw new Error("Failed")
      const data = await res.json()
      if (data.clip) {
        setClips((prev) => [data.clip as HighlightClipRecord, ...prev])
      }
      toast.success(
        burnCaptions
          ? "9:16 vertical clip queued with burned-in captions."
          : "9:16 vertical clip queued for export.",
      )
    } catch {
      toast.error("Could not queue highlight clip export.")
    } finally {
      setCreatingClipKey(null)
    }
  }

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      toast.success("Copied to clipboard.")
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500)
    } catch {
      toast.error("Could not copy to clipboard.")
    }
  }

  const displayedSegments = useMemo(() => {
    if (searchMatches !== null) {
      return searchMatches.map((m) => ({
        segment: m.segment,
        matchCount: m.matchCount,
      }))
    }
    return (transcript?.segments ?? []).map((segment) => ({
      segment,
      matchCount: 0,
    }))
  }, [searchMatches, transcript])

  return (
    <div className="space-y-6">
      {/* Video Selector Bar */}
      <Card className="border-border/60 bg-card/80 backdrop-blur">
        <CardContent className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="video-picker" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Library Video
            </Label>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Select
                value={selectedVideoId}
                onValueChange={setSelectedVideoId}
                disabled={loadingVideos || videos.length === 0}
              >
                <SelectTrigger id="video-picker" className="w-full sm:max-w-md bg-background/60">
                  <SelectValue
                    placeholder={
                      loadingVideos
                        ? "Loading videos..."
                        : videos.length === 0
                          ? "No videos in your library yet"
                          : "Choose a video"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {videos.map((video) => (
                    <SelectItem key={video.id} value={video.id}>
                      <span className="flex items-center gap-2">
                        <Film className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="truncate">{video.title}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selectedVideo?.duration ? (
                <Badge variant="secondary" className="w-fit font-mono text-xs">
                  {formatTimecode(selectedVideo.duration)}
                </Badge>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!selectedVideoId}
              onClick={() => handleDownloadCaptions("srt")}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              SRT
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!selectedVideoId}
              onClick={() => handleDownloadCaptions("vtt")}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              VTT
            </Button>
            <Button
              size="sm"
              disabled={!selectedVideoId || generatingTranscript}
              onClick={handleGenerateTranscript}
            >
              {generatingTranscript ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              )}
              {transcript ? "Refresh Transcript" : "Generate Transcript"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {!loadingVideos && videos.length === 0 ? (
        <Card className="border-dashed border-border/70 bg-card/50">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Subtitles className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-semibold">Add a video to start clipping</h3>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Upload a broadcast replay to your Video Library to generate transcripts, download captions, draft YouTube chapters, and create vertical 9:16 highlight clips.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="transcript" className="space-y-4">
          <TabsList className="grid w-full grid-cols-3 bg-muted/60 md:w-fit">
            <TabsTrigger value="transcript" className="gap-1.5">
              <Subtitles className="h-3.5 w-3.5" />
              Transcript & Captions
            </TabsTrigger>
            <TabsTrigger value="youtube" className="gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              YouTube Draft
            </TabsTrigger>
            <TabsTrigger value="clips" className="gap-1.5">
              <Scissors className="h-3.5 w-3.5" />
              Highlight Clips
            </TabsTrigger>
          </TabsList>

          {/* Transcript & Captions Tab */}
          <TabsContent value="transcript" className="space-y-4">
            <Card className="border-border/60 bg-card/80">
              <CardHeader className="pb-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle className="text-base">Timestamped Transcript</CardTitle>
                    <CardDescription>
                      Search spoken moments and export clean closed caption files.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => {
                          const next = e.target.value
                          setSearchQuery(next)
                          if (!next.trim()) setSearchMatches(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleSearchTranscript()
                        }}
                        placeholder="Search transcript..."
                        className="pl-8 bg-background/60"
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!selectedVideoId || searching}
                      onClick={() => void handleSearchTranscript()}
                    >
                      {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find"}
                    </Button>
                  </div>
                </div>
                {searchMatches !== null && (
                  <p className="pt-2 text-xs text-muted-foreground">
                    Found {searchMatches.length} matching {searchMatches.length === 1 ? "line" : "lines"} for{" "}
                    <span className="font-medium text-foreground">&ldquo;{searchQuery.trim()}&rdquo;</span>.
                  </p>
                )}
              </CardHeader>
              <CardContent>
                {loadingTranscript ? (
                  <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading transcript...
                  </div>
                ) : displayedSegments.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {searchMatches !== null
                      ? "No transcript lines matched your search."
                      : "Generate a transcript to inspect timestamps and download captions."}
                  </p>
                ) : (
                  <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                    {displayedSegments.map(({ segment, matchCount }, idx) => (
                      <div
                        key={segment.id ?? `${segment.startSec}-${idx}`}
                        className="flex flex-col gap-1.5 rounded-lg border border-border/50 bg-background/50 p-3 sm:flex-row sm:items-start sm:gap-4"
                      >
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {formatTimecode(segment.startSec)}
                          </Badge>
                          {segment.speaker && (
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {segment.speaker}
                            </span>
                          )}
                        </div>
                        <p className="flex-1 text-sm leading-relaxed text-foreground/90">
                          {segment.text}
                        </p>
                        {matchCount > 0 && (
                          <Badge variant="secondary" className="w-fit text-[10px]">
                            {matchCount} {matchCount === 1 ? "hit" : "hits"}
                          </Badge>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* YouTube Metadata Draft Tab */}
          <TabsContent value="youtube" className="space-y-4">
            <Card className="border-border/60 bg-card/80">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base">One-Click YouTube Metadata</CardTitle>
                  <CardDescription>
                    Generate punchy titles, descriptions, tags, and timestamped chapters from your transcript.
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  disabled={!selectedVideoId || generatingMetadata}
                  onClick={() => void handleGenerateMetadata()}
                >
                  {generatingMetadata ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Generate Draft
                </Button>
              </CardHeader>
              <CardContent>
                {!metadata ? (
                  <div className="rounded-lg border border-dashed border-border/60 bg-background/30 py-12 text-center">
                    <p className="text-sm text-muted-foreground">
                      Click <span className="font-medium text-foreground">Generate Draft</span> to create YouTube titles, description copy, tags, and chapters.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                          Title Options
                        </Label>
                        <Badge variant="secondary" className="text-[10px] capitalize">
                          {metadata.provider === "deterministic" ? "Smart transcript draft" : `${metadata.provider} assisted`}
                        </Badge>
                      </div>
                      <div className="space-y-2">
                        {metadata.titles.map((title, idx) => {
                          const key = `title-${idx}`
                          return (
                            <div
                              key={key}
                              className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/50 px-3 py-2.5"
                            >
                              <span className="text-sm font-medium">{title}</span>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0"
                                onClick={() => void copyText(key, title)}
                                aria-label="Copy title"
                              >
                                {copiedKey === key ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                          Description & Chapters
                        </Label>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void copyText("description", metadata.description)}
                        >
                          {copiedKey === "description" ? (
                            <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          Copy Description
                        </Button>
                      </div>
                      <Textarea
                        readOnly
                        value={metadata.description}
                        rows={8}
                        className="font-mono text-xs bg-background/50"
                      />
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                          Timestamped Chapters
                        </Label>
                        <div className="space-y-1.5 rounded-lg border border-border/50 bg-background/50 p-3">
                          {metadata.chapters.map((chapter, idx) => (
                            <div key={`${chapter.startSec}-${idx}`} className="flex items-center gap-3 text-sm">
                              <span className="font-mono text-xs text-primary">{chapter.timestamp}</span>
                              <span className="truncate text-foreground/90">{chapter.title}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Suggested Tags
                          </Label>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => void copyText("tags", metadata.tags.join(", "))}
                          >
                            {copiedKey === "tags" ? "Copied" : "Copy tags"}
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-1.5 rounded-lg border border-border/50 bg-background/50 p-3">
                          {metadata.tags.map((tag) => (
                            <Badge key={tag} variant="outline" className="text-xs font-normal">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Highlight Clips Tab */}
          <TabsContent value="clips" className="space-y-4">
            <Card className="border-border/60 bg-card/80">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-base">Magic Highlight Clips (9:16 Vertical)</CardTitle>
                  <CardDescription>
                    Auto-detected 15–60s moments framed vertically for Shorts, Reels, and TikTok.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2">
                    <Switch
                      id="burn-captions"
                      checked={burnCaptions}
                      onCheckedChange={setBurnCaptions}
                    />
                    <Label htmlFor="burn-captions" className="text-xs text-muted-foreground">
                      Burned-in captions
                    </Label>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!selectedVideoId || loadingHighlights}
                    onClick={() => void loadVideoWorkspace(selectedVideoId)}
                  >
                    <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingHighlights ? "animate-spin" : ""}`} />
                    Refresh
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                {loadingHighlights ? (
                  <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Scoring highlight moments...
                  </div>
                ) : candidates.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No highlight windows detected yet. Generate a transcript first.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {candidates.map((candidate, idx) => {
                      const clipKey = `${candidate.startSec}-${candidate.endSec}-${idx}`
                      const isCreating = creatingClipKey === clipKey
                      return (
                        <div
                          key={clipKey}
                          className="flex flex-col justify-between gap-3 rounded-xl border border-border/60 bg-background/50 p-4"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Badge className="font-mono text-[11px]">
                                  {candidate.score} Score
                                </Badge>
                                <Badge variant="outline" className="font-mono text-[11px]">
                                  {formatTimecode(candidate.startSec)} – {formatTimecode(candidate.endSec)}
                                </Badge>
                              </div>
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {Math.round(candidate.durationSec)}s · 9:16
                              </span>
                            </div>
                            <p className="text-sm font-medium leading-snug">{candidate.hook}</p>
                            <p className="text-xs text-muted-foreground">{candidate.reason}</p>
                          </div>

                          <Button
                            size="sm"
                            className="w-full"
                            disabled={isCreating}
                            onClick={() => void handleCreateClip(candidate, idx)}
                          >
                            {isCreating ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Scissors className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Export 9:16 Clip
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                )}

                {clips.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Your Export Queue
                    </Label>
                    <div className="space-y-2">
                      {clips.map((clip) => (
                        <div
                          key={clip.id}
                          className="flex flex-col gap-2 rounded-lg border border-border/50 bg-background/40 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{clip.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {formatTimecode(clip.startSec)} – {formatTimecode(clip.endSec)} ({Math.round(clip.durationSec)}s) · 1080×1920
                              {clip.burnCaptions ? " · Captioned" : ""}
                            </p>
                          </div>
                          <Badge variant="secondary" className="w-fit capitalize text-[11px]">
                            {clip.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
