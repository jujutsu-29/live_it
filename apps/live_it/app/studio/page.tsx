"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Circle,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Film,
  LayoutGrid,
  Link2,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PictureInPicture2,
  Plus,
  Radio,
  RefreshCw,
  Settings2,
  Square,
  Trash2,
  User,
  UserCheck,
  UserMinus,
  Users,
  Video,
  VideoOff,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import {
  STUDIO_SCENES,
  StudioStage,
  type StudioGuest,
  type StudioScene,
} from "@/components/studio-stage"
import { generatePresignedUploadUrl, saveVideoMetadata } from "@/lib/actions/videos"
import { isStaging } from "@/lib/features"
import { cn } from "@/lib/utils"
import { useToast } from "@/hooks/use-toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"

interface RecordedTake {
  id: string
  filename: string
  url: string
  blob: Blob
  sizeBytes: number
  durationSeconds: number
  createdAt: Date
  scene: StudioScene
  mimeType: string
  savedVideoId?: string
}

interface StudioDestinationItem {
  id: string
  platform: string
  label: string
  isEnabled: boolean
  hasKey: boolean
}

interface DestinationReadiness {
  loading: boolean
  destinations: StudioDestinationItem[]
  activeCount: number
  maxActiveDestinations: number | null
  planName: string | null
}

const PLATFORM_LABELS: Record<string, string> = {
  youtube: "YouTube",
  twitch: "Twitch",
  kick: "Kick",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  custom_rtmp: "Custom RTMP",
}

type VideoResolution = "720p" | "1080p"

const RESOLUTION_MAP: Record<VideoResolution, { width: number; height: number }> = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
}

function generateRoomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `rm-${crypto.randomUUID().slice(0, 8)}`
  }
  return `rm-${Math.random().toString(36).slice(2, 10)}`
}

function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return [hours, minutes, seconds].map((n) => n.toString().padStart(2, "0")).join(":")
  }
  return [minutes, seconds].map((n) => n.toString().padStart(2, "0")).join(":")
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "video/webm"
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ]
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type
  }
  return "video/webm"
}

function getSceneIcon(scene: StudioScene) {
  switch (scene) {
    case "solo":
      return User
    case "screen":
      return Monitor
    case "pip":
      return PictureInPicture2
    case "split":
      return LayoutGrid
  }
}

function StudioLoadingFallback() {
  return (
    <AppShell
      title="Browser Studio"
      description="Capture camera, screen, guests, and local recordings directly in your browser."
    >
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Skeleton className="aspect-video w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
        <div className="space-y-4 lg:col-span-4">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      </div>
    </AppShell>
  )
}

function StudioWorkspace() {
  const { data: session } = useSession()
  const searchParams = useSearchParams()
  const { toast } = useToast()

  const hostName = session?.user?.name || "Creator"
  const hostImage = session?.user?.image || null

  const queryRoom = searchParams.get("room")
  const isGuestMode = searchParams.get("role") === "guest"

  // Room & Invite state
  const [roomId, setRoomId] = useState<string>("")
  const [origin, setOrigin] = useState<string>("")
  const [copiedInvite, setCopiedInvite] = useState(false)

  // Scene & media state
  const [scene, setScene] = useState<StudioScene>("solo")
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
  const [audioStream, setAudioStream] = useState<MediaStream | null>(null)
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null)
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [micEnabled, setMicEnabled] = useState(false)
  const [screenEnabled, setScreenEnabled] = useState(false)
  const [audioLevel, setAudioLevel] = useState(0)

  // Hardware devices
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([])
  const [selectedCameraId, setSelectedCameraId] = useState<string>("")
  const [selectedMicId, setSelectedMicId] = useState<string>("")
  const [resolution, setResolution] = useState<VideoResolution>("1080p")

  // Local MediaRecorder state
  const [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [recordings, setRecordings] = useState<RecordedTake[]>([])
  const [uploadingTakeId, setUploadingTakeId] = useState<string | null>(null)

  // Guest roster state
  const [guests, setGuests] = useState<StudioGuest[]>([])
  const [newGuestName, setNewGuestName] = useState("")
  const [newGuestRole, setNewGuestRole] = useState<"guest" | "co-host">("guest")

  // Destination readiness state (all connected multi-platform destinations)
  const [destination, setDestination] = useState<DestinationReadiness>({
    loading: true,
    destinations: [],
    activeCount: 0,
    maxActiveDestinations: null,
    planName: null,
  })

  // Refs for cleanup
  const cameraStreamRef = useRef<MediaStream | null>(null)
  const audioStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<Blob[]>([])
  const recordingStartRef = useRef<number>(0)
  const recordingSceneRef = useRef<StudioScene>("solo")
  const mixAudioCtxRef = useRef<AudioContext | null>(null)
  const recordingsRef = useRef<RecordedTake[]>([])

  useEffect(() => {
    recordingsRef.current = recordings
  }, [recordings])

  // Initialize room ID and origin on client
  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin)
    }
    setRoomId(queryRoom && queryRoom.trim().length > 0 ? queryRoom.trim() : generateRoomId())
  }, [queryRoom])

  const inviteUrl = useMemo(() => {
    if (!origin || !roomId) return ""
    return `${origin}/studio?room=${encodeURIComponent(roomId)}&role=guest`
  }, [origin, roomId])

  // Check real multi-platform destination readiness from /api/destinations
  const loadDestinationReadiness = useCallback(async () => {
    setDestination((prev) => ({ ...prev, loading: true }))
    try {
      const res = await fetch("/api/destinations", { cache: "no-store" })
      if (!res.ok) throw new Error("Failed to load destinations")
      const data = (await res.json()) as {
        destinations?: StudioDestinationItem[]
        activeCount?: number
        planLimit?: { planName?: string; maxActiveDestinations?: number }
      }
      const list = Array.isArray(data.destinations) ? data.destinations : []
      setDestination({
        loading: false,
        destinations: list,
        activeCount: typeof data.activeCount === "number"
          ? data.activeCount
          : list.filter((d) => d.isEnabled).length,
        maxActiveDestinations: data.planLimit?.maxActiveDestinations ?? null,
        planName: data.planLimit?.planName ?? null,
      })
    } catch {
      setDestination({
        loading: false,
        destinations: [],
        activeCount: 0,
        maxActiveDestinations: null,
        planName: null,
      })
    }
  }, [])

  useEffect(() => {
    void loadDestinationReadiness()
    const handleFocus = () => {
      void loadDestinationReadiness()
    }
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadDestinationReadiness()
      }
    }
    window.addEventListener("focus", handleFocus)
    document.addEventListener("visibilitychange", handleVisibility)
    return () => {
      window.removeEventListener("focus", handleFocus)
      document.removeEventListener("visibilitychange", handleVisibility)
    }
  }, [loadDestinationReadiness])

  // Enumerate real hardware devices
  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      const videoInputs = all.filter((d) => d.kind === "videoinput" && d.deviceId.trim().length > 0)
      const audioInputs = all.filter((d) => d.kind === "audioinput" && d.deviceId.trim().length > 0)

      setCameras(videoInputs)
      setMicrophones(audioInputs)

      setSelectedCameraId((current) =>
        videoInputs.some((d) => d.deviceId === current)
          ? current
          : videoInputs[0]?.deviceId ?? "",
      )
      setSelectedMicId((current) =>
        audioInputs.some((d) => d.deviceId === current)
          ? current
          : audioInputs[0]?.deviceId ?? "",
      )
    } catch {
      // Permission not yet granted or browser blocked enumeration
    }
  }, [])

  useEffect(() => {
    void refreshDevices()
    const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined
    if (!mediaDevices?.addEventListener) return
    const handleDeviceChange = () => {
      void refreshDevices()
    }
    mediaDevices.addEventListener("devicechange", handleDeviceChange)
    return () => {
      mediaDevices.removeEventListener("devicechange", handleDeviceChange)
    }
  }, [refreshDevices])

  // WebAudio AnalyserNode for live mic VU meter
  useEffect(() => {
    if (!audioStream || !micEnabled) {
      setAudioLevel(0)
      return
    }

    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined

    if (!AudioCtx) {
      setAudioLevel(0)
      return
    }

    const audioCtx = new AudioCtx()
    const analyser = audioCtx.createAnalyser()
    analyser.fftSize = 256
    analyser.smoothingTimeConstant = 0.78

    const source = audioCtx.createMediaStreamSource(audioStream)
    source.connect(analyser)

    const buffer = new Uint8Array(analyser.fftSize)
    let rafId = 0

    const tick = () => {
      analyser.getByteTimeDomainData(buffer)
      let sumSquares = 0
      for (let i = 0; i < buffer.length; i++) {
        const normalized = (buffer[i] - 128) / 128
        sumSquares += normalized * normalized
      }
      const rms = Math.sqrt(sumSquares / buffer.length)
      const scaled = Math.min(100, Math.round(rms * 280))
      setAudioLevel(scaled)
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
      source.disconnect()
      analyser.disconnect()
      void audioCtx.close()
      setAudioLevel(0)
    }
  }, [audioStream, micEnabled])

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) return
    const interval = window.setInterval(() => {
      setRecordingSeconds(Math.max(0, Math.floor((Date.now() - recordingStartRef.current) / 1000)))
    }, 500)
    return () => window.clearInterval(interval)
  }, [isRecording])

  // Cleanup all streams, recorder, and object URLs on unmount
  useEffect(() => {
    return () => {
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop())
      audioStreamRef.current?.getTracks().forEach((t) => t.stop())
      screenStreamRef.current?.getTracks().forEach((t) => t.stop())
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop()
        } catch {
          // Ignore stop errors during teardown
        }
      }
      if (mixAudioCtxRef.current) {
        void mixAudioCtxRef.current.close()
      }
      recordingsRef.current.forEach((take) => URL.revokeObjectURL(take.url))
    }
  }, [])

  // Acquire / stop camera stream
  const startCamera = useCallback(
    async (deviceId?: string, targetRes: VideoResolution = resolution) => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        toast({
          title: "Camera unavailable",
          description: "Your browser does not support camera capture in this context.",
          variant: "destructive",
        })
        return false
      }

      try {
        cameraStreamRef.current?.getTracks().forEach((t) => t.stop())
        const dims = RESOLUTION_MAP[targetRes]
        const videoConstraints: MediaTrackConstraints = {
          width: { ideal: dims.width },
          height: { ideal: dims.height },
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        })
        cameraStreamRef.current = stream
        setCameraStream(stream)
        setCameraEnabled(true)
        await refreshDevices()
        return true
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Please allow camera permissions in your browser."
        toast({
          title: "Camera access denied",
          description: message,
          variant: "destructive",
        })
        return false
      }
    },
    [refreshDevices, resolution, toast],
  )

  const stopCamera = useCallback(() => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop())
    cameraStreamRef.current = null
    setCameraStream(null)
    setCameraEnabled(false)
  }, [])

  const handleToggleCamera = async () => {
    if (cameraEnabled) {
      stopCamera()
    } else {
      await startCamera(selectedCameraId || undefined, resolution)
    }
  }

  // Acquire / stop microphone stream
  const startMic = useCallback(
    async (deviceId?: string) => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        toast({
          title: "Microphone unavailable",
          description: "Your browser does not support microphone capture in this context.",
          variant: "destructive",
        })
        return false
      }

      try {
        audioStreamRef.current?.getTracks().forEach((t) => t.stop())
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        })
        audioStreamRef.current = stream
        setAudioStream(stream)
        setMicEnabled(true)
        await refreshDevices()
        return true
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Please allow microphone permissions in your browser."
        toast({
          title: "Microphone access denied",
          description: message,
          variant: "destructive",
        })
        return false
      }
    },
    [refreshDevices, toast],
  )

  const stopMic = useCallback(() => {
    audioStreamRef.current?.getTracks().forEach((t) => t.stop())
    audioStreamRef.current = null
    setAudioStream(null)
    setMicEnabled(false)
  }, [])

  const handleToggleMic = async () => {
    if (micEnabled) {
      stopMic()
    } else {
      await startMic(selectedMicId || undefined)
    }
  }

  // Screen sharing via getDisplayMedia with automatic onended cleanup
  const stopScreenShare = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop())
    screenStreamRef.current = null
    setScreenStream(null)
    setScreenEnabled(false)
  }, [])

  const handleToggleScreenShare = async () => {
    if (screenEnabled) {
      stopScreenShare()
      return
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
      toast({
        title: "Screen sharing unavailable",
        description: "Your browser does not support screen capture in this context.",
        variant: "destructive",
      })
      return
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      })
      const videoTrack = stream.getVideoTracks()[0]
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenShare()
          toast({
            title: "Screen sharing ended",
            description: "Your screen share track was stopped.",
          })
        }
      }
      screenStreamRef.current = stream
      setScreenStream(stream)
      setScreenEnabled(true)

      // Auto-switch from Solo to PiP (if camera on) or Screen Only for smooth UX
      setScene((current) => {
        if (current === "solo") {
          return cameraStreamRef.current ? "pip" : "screen"
        }
        return current
      })
    } catch (err) {
      // Ignore user cancellation gracefully
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        return
      }
      toast({
        title: "Screen share failed",
        description: err instanceof Error ? err.message : "Could not start screen sharing.",
        variant: "destructive",
      })
    }
  }

  // Switch hardware devices seamlessly if already active
  const handleCameraDeviceChange = async (deviceId: string) => {
    setSelectedCameraId(deviceId)
    if (cameraEnabled) {
      await startCamera(deviceId, resolution)
    }
  }

  const handleMicDeviceChange = async (deviceId: string) => {
    setSelectedMicId(deviceId)
    if (micEnabled) {
      await startMic(deviceId)
    }
  }

  const handleResolutionChange = async (nextRes: VideoResolution) => {
    setResolution(nextRes)
    if (cameraEnabled) {
      await startCamera(selectedCameraId || undefined, nextRes)
    }
  }

  // Local MediaRecorder (video/webm)
  const handleStartRecording = () => {
    if (typeof MediaRecorder === "undefined") {
      toast({
        title: "Recording unsupported",
        description: "Your browser does not support MediaRecorder.",
        variant: "destructive",
      })
      return
    }

    const activeVideoTrack =
      scene === "screen" || scene === "pip"
        ? screenStreamRef.current?.getVideoTracks()[0] ??
          cameraStreamRef.current?.getVideoTracks()[0]
        : cameraStreamRef.current?.getVideoTracks()[0] ??
          screenStreamRef.current?.getVideoTracks()[0]

    const micTrack = audioStreamRef.current?.getAudioTracks()[0] ?? null
    const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0] ?? null

    if (!activeVideoTrack && !micTrack && !screenAudioTrack) {
      toast({
        title: "No media active",
        description: "Turn on your camera, microphone, or screen share before recording.",
        variant: "destructive",
      })
      return
    }

    const tracks: MediaStreamTrack[] = []
    if (activeVideoTrack) {
      tracks.push(activeVideoTrack)
    }

    if (micTrack && screenAudioTrack) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AudioCtx) {
        const ctx = new AudioCtx()
        const dest = ctx.createMediaStreamDestination()
        ctx.createMediaStreamSource(new MediaStream([micTrack])).connect(dest)
        ctx.createMediaStreamSource(new MediaStream([screenAudioTrack])).connect(dest)
        mixAudioCtxRef.current = ctx
        dest.stream.getAudioTracks().forEach((t) => tracks.push(t))
      } else {
        tracks.push(micTrack)
      }
    } else if (micTrack) {
      tracks.push(micTrack)
    } else if (screenAudioTrack) {
      tracks.push(screenAudioTrack)
    }

    const combinedStream = new MediaStream(tracks)
    const mimeType = pickRecorderMimeType()

    try {
      const recorder = new MediaRecorder(combinedStream, { mimeType })
      recordedChunksRef.current = []
      recordingStartRef.current = Date.now()
      recordingSceneRef.current = scene

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data)
        }
      }

      recorder.onstop = () => {
        if (mixAudioCtxRef.current) {
          void mixAudioCtxRef.current.close()
          mixAudioCtxRef.current = null
        }
        const blob = new Blob(recordedChunksRef.current, { type: mimeType })
        const url = URL.createObjectURL(blob)
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - recordingStartRef.current) / 1000),
        )
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
        const take: RecordedTake = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          filename: `permarelay-studio-${stamp}.webm`,
          url,
          blob,
          sizeBytes: blob.size,
          durationSeconds,
          createdAt: new Date(),
          scene: recordingSceneRef.current,
          mimeType,
        }
        setRecordings((prev) => [take, ...prev])
        setIsRecording(false)
        setRecordingSeconds(0)
        toast({
          title: "Recording ready",
          description: `${take.filename} (${formatBytes(take.sizeBytes)}) — click Save to Library to keep it in the cloud or Download locally.`,
        })
      }

      recorder.start(1000)
      mediaRecorderRef.current = recorder
      setRecordingSeconds(0)
      setIsRecording(true)
    } catch (err) {
      toast({
        title: "Could not start recording",
        description: err instanceof Error ? err.message : "MediaRecorder initialization failed.",
        variant: "destructive",
      })
    }
  }

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop()
    }
  }

  const handleDeleteRecording = (id: string) => {
    setRecordings((prev) => {
      const target = prev.find((r) => r.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return prev.filter((r) => r.id !== id)
    })
  }

  const handleSaveRecordingToLibrary = async (take: RecordedTake) => {
    if (take.savedVideoId || uploadingTakeId) return
    setUploadingTakeId(take.id)
    try {
      const baseContentType = take.mimeType.split(";")[0] || "video/webm"
      const uploadForm = new FormData()
      uploadForm.set("fileName", take.filename)
      uploadForm.set("contentType", baseContentType)
      uploadForm.set("fileSize", String(take.sizeBytes))

      const presigned = await generatePresignedUploadUrl(uploadForm)
      if (!presigned?.success || !presigned.url || !presigned.key) {
        throw new Error(presigned?.error || "Could not prepare upload to your video library.")
      }

      const putRes = await fetch(presigned.url, {
        method: "PUT",
        headers: { "Content-Type": baseContentType },
        body: take.blob,
      })
      if (!putRes.ok) {
        throw new Error("Cloud upload failed. Please try again.")
      }

      const metaForm = new FormData()
      metaForm.set("s3Key", presigned.key)
      metaForm.set("title", take.filename.replace(/\.webm$/i, ""))

      const saved = await saveVideoMetadata(metaForm)
      if (!saved?.success || !saved.video?.id) {
        throw new Error(saved?.error || "Could not save recording to your video library.")
      }

      setRecordings((prev) =>
        prev.map((item) =>
          item.id === take.id ? { ...item, savedVideoId: saved.video!.id } : item,
        ),
      )

      toast({
        title: "Saved to Video Library",
        description: `"${saved.video.title}" is now ready to loop 24/7 or schedule in your Video Library.`,
      })
    } catch (err) {
      toast({
        title: "Upload failed",
        description: err instanceof Error ? err.message : "Could not save recording.",
        variant: "destructive",
      })
    } finally {
      setUploadingTakeId(null)
    }
  }

  // Guest Invite & Roster actions
  const handleCopyInviteLink = async () => {
    if (!inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopiedInvite(true)
      toast({
        title: "Invite link copied",
        description: "Share this link with your guest to join the studio room.",
      })
      window.setTimeout(() => setCopiedInvite(false), 2000)
    } catch {
      toast({
        title: "Copy failed",
        description: "Select and copy the invite link manually.",
        variant: "destructive",
      })
    }
  }

  const handleAddGuest = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newGuestName.trim()
    if (!trimmed) return

    const guest: StudioGuest = {
      id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      role: newGuestRole,
      status: "on-stage",
      muted: false,
      cameraOn: true,
    }
    setGuests((prev) => [...prev, guest])
    setNewGuestName("")
    if (scene === "solo") {
      setScene("split")
    }
    toast({
      title: "Guest slot added",
      description: `${trimmed} is ready in the Side-by-Side stage layout.`,
    })
  }

  const handleToggleGuestMute = (id: string) => {
    setGuests((prev) => prev.map((g) => (g.id === id ? { ...g, muted: !g.muted } : g)))
  }

  const handleToggleGuestStage = (id: string) => {
    setGuests((prev) =>
      prev.map((g) =>
        g.id === id
          ? { ...g, status: g.status === "on-stage" ? "greenroom" : "on-stage" }
          : g,
      ),
    )
  }

  const handleRemoveGuest = (id: string) => {
    setGuests((prev) => prev.filter((g) => g.id !== id))
  }

  const onStageGuests = useMemo(
    () => guests.filter((g) => g.status === "on-stage"),
    [guests],
  )

  const activeDestinations = useMemo(
    () => destination.destinations.filter((d) => d.isEnabled && d.hasKey),
    [destination.destinations],
  )
  const destinationReady = activeDestinations.length > 0

  return (
    <AppShell
      title="Browser Studio"
      description={
        isStaging
          ? "Live stage, scene switching, guest invites, and browser recording."
          : "Live stage, scene switching, and browser recording saved straight to your cloud Video Library."
      }
      liveStatus={{
        isLive: isRecording,
        label: isRecording ? "Recording local take" : "Studio standby",
      }}
      headerActions={
        destination.loading ? (
          <Badge variant="outline" className="hidden sm:inline-flex text-muted-foreground">
            Checking destinations…
          </Badge>
        ) : destinationReady ? (
          <Badge
            variant="outline"
            className="hidden sm:inline-flex border-emerald-500/30 bg-emerald-500/10 text-emerald-500 dark:text-emerald-400"
          >
            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
            {activeDestinations.length}{" "}
            {activeDestinations.length === 1 ? "Destination Ready" : "Destinations Ready"}
          </Badge>
        ) : (
          <Button asChild size="sm" variant="outline" className="hidden sm:inline-flex h-8">
            <Link href="/destinations">
              <AlertCircle className="mr-1.5 h-3.5 w-3.5 text-amber-500" />
              Configure Destinations
            </Link>
          </Button>
        )
      }
    >
      {isGuestMode && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <Users className="h-4 w-4 text-indigo-400 shrink-0" />
            <p className="text-foreground">
              Joined room <span className="font-mono font-semibold">{roomId}</span> as{" "}
              <span className="font-semibold">Guest</span>. Enable your camera &amp; mic below to check your feed.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/studio">Switch to Host Studio</Link>
          </Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Main Stage & Controls (8 cols) */}
        <div className="space-y-4 lg:col-span-8">
          {/* Live Stage Canvas */}
          <StudioStage
            scene={scene}
            cameraStream={cameraStream}
            screenStream={screenStream}
            cameraEnabled={cameraEnabled}
            micEnabled={micEnabled}
            audioLevel={audioLevel}
            isRecording={isRecording}
            recordingSeconds={recordingSeconds}
            hostName={hostName}
            hostImage={hostImage}
            activeGuests={onStageGuests}
            roomId={roomId}
            isGuestMode={isGuestMode}
          />

          {/* Scene Switcher Bar */}
          <Card className="border-border/80">
            <CardContent className="p-3 sm:p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Scenes
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  {STUDIO_SCENES.map((item) => {
                    const Icon = getSceneIcon(item.id)
                    const active = scene === item.id
                    return (
                      <Button
                        key={item.id}
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        onClick={() => setScene(item.id)}
                        className={cn(
                          "justify-start sm:justify-center gap-2 transition-all",
                          active && "shadow-sm",
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Button>
                    )
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Media & Recording Control Dock */}
          <Card className="border-border/80">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  size="default"
                  variant={cameraEnabled ? "default" : "outline"}
                  onClick={() => void handleToggleCamera()}
                  className="gap-2"
                >
                  {cameraEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                  <span>{cameraEnabled ? "Camera On" : "Start Camera"}</span>
                </Button>

                <Button
                  type="button"
                  size="default"
                  variant={micEnabled ? "default" : "outline"}
                  onClick={() => void handleToggleMic()}
                  className="gap-2"
                >
                  {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  <span>{micEnabled ? "Mic Active" : "Unmute Mic"}</span>
                </Button>

                <Button
                  type="button"
                  size="default"
                  variant={screenEnabled ? "default" : "outline"}
                  onClick={() => void handleToggleScreenShare()}
                  className="gap-2"
                >
                  {screenEnabled ? (
                    <Monitor className="h-4 w-4" />
                  ) : (
                    <MonitorOff className="h-4 w-4" />
                  )}
                  <span>{screenEnabled ? "Stop Sharing" : "Share Screen"}</span>
                </Button>
              </div>

              <div className="flex items-center gap-2.5">
                {!isRecording ? (
                  <Button
                    type="button"
                    size="default"
                    onClick={handleStartRecording}
                    className="gap-2 bg-red-600 text-white hover:bg-red-700"
                  >
                    <Circle className="h-3.5 w-3.5 fill-current" />
                    <span>Record Take</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="default"
                    variant="destructive"
                    onClick={handleStopRecording}
                    className="gap-2"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Stop ({formatDuration(recordingSeconds)})</span>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Local Recordings List */}
          <Card className="border-border/80">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Film className="h-4 w-4 text-primary" />
                    Recorded Takes
                  </CardTitle>
                  <CardDescription>
                    Save recordings straight to your cloud Video Library for 24/7 streaming, or download locally as WebM.
                  </CardDescription>
                </div>
                {recordings.length > 0 && (
                  <Badge variant="secondary" className="font-mono text-xs">
                    {recordings.length} {recordings.length === 1 ? "take" : "takes"}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {recordings.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-8 text-center">
                  <Film className="mb-2 h-8 w-8 text-muted-foreground/50" />
                  <p className="text-sm font-medium text-foreground">No recordings yet</p>
                  <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                    Enable your camera, mic, or screen share and click Record Take to capture a local WebM video.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {recordings.map((take) => (
                    <div
                      key={take.id}
                      className="flex flex-col gap-3 rounded-lg border border-border bg-card/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="truncate font-mono text-xs font-medium text-foreground">
                          {take.filename}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>{formatDuration(take.durationSeconds)}</span>
                          <span>•</span>
                          <span>{formatBytes(take.sizeBytes)}</span>
                          <span>•</span>
                          <span className="capitalize">{take.scene} scene</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap shrink-0 items-center gap-2">
                        {take.savedVideoId ? (
                          <Button asChild size="sm" variant="secondary" className="gap-1.5 text-emerald-400">
                            <Link href="/video-library">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              In Library
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="gap-1.5"
                            disabled={uploadingTakeId === take.id}
                            onClick={() => void handleSaveRecordingToLibrary(take)}
                          >
                            {uploadingTakeId === take.id ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Saving…
                              </>
                            ) : (
                              <>
                                <CloudUpload className="h-3.5 w-3.5" />
                                Save to Library
                              </>
                            )}
                          </Button>
                        )}
                        <Button asChild size="sm" variant="outline" className="gap-1.5">
                          <a href={take.url} download={take.filename}>
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </a>
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteRecording(take.id)}
                          aria-label={`Delete ${take.filename}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Control Sidebar (4 cols) */}
        <div className="space-y-5 lg:col-span-4">
          {/* Destination Readiness */}
          <Card className="border-border/80">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Radio className="h-4 w-4 text-primary" />
                  Destination Readiness
                </CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground"
                  onClick={() => void loadDestinationReadiness()}
                  aria-label="Refresh destination status"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", destination.loading && "animate-spin")} />
                </Button>
              </div>
              <CardDescription>
                Live status across your connected broadcast destinations.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {destination.loading ? (
                <div className="space-y-2">
                  <Skeleton className="h-9 w-full rounded-md" />
                  <Skeleton className="h-9 w-full rounded-md" />
                </div>
              ) : (
                <>
                  {destination.destinations.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">
                      No destinations connected yet. Connect YouTube, Twitch, Kick, Facebook, LinkedIn, or Custom RTMP to broadcast.
                    </div>
                  ) : (
                    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Active Channels</span>
                        <span className="font-mono font-medium text-foreground">
                          {destination.activeCount}
                          {destination.maxActiveDestinations !== null
                            ? ` / ${destination.maxActiveDestinations}`
                            : ""}
                          {destination.planName ? ` · ${destination.planName}` : ""}
                        </span>
                      </div>
                      {destination.destinations.map((dest) => (
                        <div key={dest.id} className="space-y-2">
                          <Separator />
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">
                                {dest.label}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {PLATFORM_LABELS[dest.platform] ?? dest.platform}
                              </p>
                            </div>
                            {dest.isEnabled && dest.hasKey ? (
                              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-emerald-500">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Active
                              </span>
                            ) : !dest.hasKey ? (
                              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-amber-500">
                                <AlertCircle className="h-3.5 w-3.5" />
                                Missing key
                              </span>
                            ) : (
                              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-muted-foreground">
                                Paused
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {!destinationReady ? (
                    <Button asChild size="sm" className="w-full gap-1.5">
                      <Link href="/destinations">
                        <span>Connect Destinations</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="outline" className="w-full gap-1.5">
                      <Link href="/destinations">
                        <span>Manage Destinations</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Guest Invite & Roster Panel (Staging only until live WebRTC is wired — #124) */}
          {isStaging && (
          <Card className="border-border/80">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="h-4 w-4 text-primary" />
                  Guest Invite &amp; Roster
                </CardTitle>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {onStageGuests.length} on stage
                </Badge>
              </div>
              <CardDescription>
                Share your room invite link and manage guests in the Side-by-Side layout.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Invite URL Box */}
              <div className="space-y-1.5">
                <Label htmlFor="guest-invite-url" className="text-xs text-muted-foreground">
                  Room Invite URL
                </Label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      id="guest-invite-url"
                      readOnly
                      value={inviteUrl || "Generating room link…"}
                      className="h-9 pl-8 font-mono text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleCopyInviteLink()}
                    disabled={!inviteUrl}
                    className="h-9 shrink-0 gap-1.5"
                  >
                    {copiedInvite ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <Separator />

              {/* Add Guest Slot Form */}
              <form onSubmit={handleAddGuest} className="space-y-2">
                <Label htmlFor="add-guest-name" className="text-xs text-muted-foreground">
                  Add Guest Slot
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="add-guest-name"
                    placeholder="Guest name (e.g. Alex Rivera)"
                    value={newGuestName}
                    onChange={(e) => setNewGuestName(e.target.value)}
                    className="h-9 text-sm"
                  />
                  <Select
                    value={newGuestRole}
                    onValueChange={(v) => setNewGuestRole(v as "guest" | "co-host")}
                  >
                    <SelectTrigger className="h-9 w-[104px] shrink-0 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="guest">Guest</SelectItem>
                      <SelectItem value="co-host">Co-Host</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="submit"
                    size="icon"
                    className="h-9 w-9 shrink-0"
                    disabled={!newGuestName.trim()}
                    aria-label="Add guest slot"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </form>

              {/* Roster List */}
              {guests.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No guests in this room yet. Copy the invite link or add a guest slot above to stage a Side-by-Side layout.
                </div>
              ) : (
                <ScrollArea className="max-h-56 pr-1">
                  <div className="space-y-2">
                    {guests.map((guest) => (
                      <div
                        key={guest.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card/60 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-medium text-foreground">
                              {guest.name}
                            </p>
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px] capitalize">
                              {guest.role}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {guest.status === "on-stage" ? "On Stage" : "In Greenroom"}
                            {guest.muted ? " • Muted" : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant={guest.status === "on-stage" ? "secondary" : "ghost"}
                            className="h-7 w-7"
                            onClick={() => handleToggleGuestStage(guest.id)}
                            title={
                              guest.status === "on-stage"
                                ? "Move to greenroom"
                                : "Bring on stage"
                            }
                            aria-label={
                              guest.status === "on-stage"
                                ? `Move ${guest.name} to greenroom`
                                : `Bring ${guest.name} on stage`
                            }
                          >
                            {guest.status === "on-stage" ? (
                              <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <UserMinus className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() => handleToggleGuestMute(guest.id)}
                            title={guest.muted ? "Unmute guest" : "Mute guest"}
                            aria-label={
                              guest.muted ? `Unmute ${guest.name}` : `Mute ${guest.name}`
                            }
                          >
                            {guest.muted ? (
                              <MicOff className="h-3.5 w-3.5 text-red-500" />
                            ) : (
                              <Mic className="h-3.5 w-3.5 text-emerald-500" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => handleRemoveGuest(guest.id)}
                            title="Remove guest"
                            aria-label={`Remove ${guest.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
          )}

          {/* Hardware Device & Capture Settings */}
          <Card className="border-border/80">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Settings2 className="h-4 w-4 text-primary" />
                  Devices &amp; Quality
                </CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground"
                  onClick={() => void refreshDevices()}
                  aria-label="Refresh connected devices"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              </div>
              <CardDescription>
                Select connected camera, microphone, and capture resolution.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="studio-camera-select" className="text-xs">
                  Camera
                </Label>
                <Select
                  value={selectedCameraId}
                  onValueChange={(value) => void handleCameraDeviceChange(value)}
                  disabled={cameras.length === 0}
                >
                  <SelectTrigger id="studio-camera-select" className="h-9 text-xs">
                    <SelectValue
                      placeholder={
                        cameras.length === 0
                          ? "Enable camera to detect devices"
                          : "Select camera"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {cameras.map((device, idx) => (
                      <SelectItem key={device.deviceId} value={device.deviceId}>
                        {device.label || `Camera ${idx + 1}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="studio-mic-select" className="text-xs">
                  Microphone
                </Label>
                <Select
                  value={selectedMicId}
                  onValueChange={(value) => void handleMicDeviceChange(value)}
                  disabled={microphones.length === 0}
                >
                  <SelectTrigger id="studio-mic-select" className="h-9 text-xs">
                    <SelectValue
                      placeholder={
                        microphones.length === 0
                          ? "Enable mic to detect devices"
                          : "Select microphone"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {microphones.map((device, idx) => (
                      <SelectItem key={device.deviceId} value={device.deviceId}>
                        {device.label || `Microphone ${idx + 1}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="studio-resolution-select" className="text-xs">
                  Camera Capture Resolution
                </Label>
                <Select
                  value={resolution}
                  onValueChange={(value) => void handleResolutionChange(value as VideoResolution)}
                >
                  <SelectTrigger id="studio-resolution-select" className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="720p">720p HD (1280 × 720)</SelectItem>
                    <SelectItem value="1080p">1080p Full HD (1920 × 1080)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  )
}

export default function StudioPage() {
  return (
    <AuthGuard>
      <Suspense fallback={<StudioLoadingFallback />}>
        <StudioWorkspace />
      </Suspense>
    </AuthGuard>
  )
}
