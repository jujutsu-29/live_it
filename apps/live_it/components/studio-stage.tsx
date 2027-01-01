"use client"

import { useEffect, useRef } from "react"
import {
  LayoutGrid,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PictureInPicture2,
  User,
  Users,
  VideoOff,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

export type StudioScene = "solo" | "screen" | "pip" | "split"

export interface StudioSceneMeta {
  id: StudioScene
  label: string
  shortLabel: string
  description: string
}

export const STUDIO_SCENES: StudioSceneMeta[] = [
  {
    id: "solo",
    label: "Solo Camera",
    shortLabel: "Solo",
    description: "Full-frame host camera",
  },
  {
    id: "screen",
    label: "Screen Only",
    shortLabel: "Screen",
    description: "Full-frame screen share",
  },
  {
    id: "pip",
    label: "Picture-in-Picture",
    shortLabel: "PiP",
    description: "Screen share with host camera overlay",
  },
  {
    id: "split",
    label: "Side-by-Side Guest",
    shortLabel: "Split",
    description: "Host and guest split stage",
  },
]

export interface StudioGuest {
  id: string
  name: string
  role: "guest" | "co-host"
  status: "invited" | "greenroom" | "on-stage"
  muted: boolean
  cameraOn: boolean
}

export interface StudioStageProps {
  scene: StudioScene
  cameraStream: MediaStream | null
  screenStream: MediaStream | null
  cameraEnabled: boolean
  micEnabled: boolean
  audioLevel: number
  isRecording: boolean
  recordingSeconds: number
  hostName: string
  hostImage?: string | null
  activeGuests: StudioGuest[]
  roomId?: string
  isGuestMode?: boolean
  className?: string
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "CR"
  return parts
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()
}

function formatTimer(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((n) => n.toString().padStart(2, "0")).join(":")
}

function StreamVideo({
  stream,
  mirrored = false,
  fit = "cover",
  className,
}: {
  stream: MediaStream
  mirrored?: boolean
  fit?: "cover" | "contain"
  className?: string
}) {
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.srcObject = stream
    el.play().catch(() => {
      // Autoplay may be deferred until user interaction; muted video typically plays immediately.
    })
    return () => {
      el.srcObject = null
    }
  }, [stream])

  return (
    <video
      ref={videoRef}
      autoPlay
      muted
      playsInline
      className={cn(
        "h-full w-full",
        fit === "cover" ? "object-cover" : "object-contain",
        mirrored && "-scale-x-100",
        className,
      )}
    />
  )
}

function CameraOffFallback({
  name,
  image,
  compact = false,
  subtitle = "Camera is off",
}: {
  name: string
  image?: string | null
  compact?: boolean
  subtitle?: string
}) {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-black text-zinc-200 select-none">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,0.06),transparent_60%)]"
      />
      <Avatar
        className={cn(
          "border border-white/10 shadow-xl ring-4 ring-white/[0.03]",
          compact ? "h-12 w-12" : "h-20 w-20 sm:h-24 sm:w-24",
        )}
      >
        <AvatarImage src={image || undefined} alt={name} />
        <AvatarFallback
          className={cn(
            "bg-zinc-800 font-semibold text-zinc-100",
            compact ? "text-sm" : "text-xl sm:text-2xl",
          )}
        >
          {getInitials(name)}
        </AvatarFallback>
      </Avatar>
      {!compact && (
        <div className="mt-4 flex flex-col items-center gap-1 text-center px-4">
          <p className="text-sm font-medium text-zinc-100">{name}</p>
          <p className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <VideoOff className="h-3.5 w-3.5 text-zinc-500" />
            <span>{subtitle}</span>
          </p>
        </div>
      )}
    </div>
  )
}

function ScreenEmptyState() {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-black px-6 text-center select-none">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-400">
        <MonitorOff className="h-6 w-6" />
      </div>
      <p className="text-sm font-medium text-zinc-200">No screen share active</p>
      <p className="mt-1 max-w-xs text-xs text-zinc-400">
        Click <span className="font-medium text-zinc-200">Share Screen</span> in the control bar below to present a window, tab, or display.
      </p>
    </div>
  )
}

function GuestTile({ guest }: { guest: StudioGuest }) {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(99,102,241,0.10),transparent_65%)]"
      />
      <Avatar className="h-16 w-16 sm:h-20 sm:w-20 border border-indigo-400/25 shadow-xl ring-4 ring-indigo-500/10">
        <AvatarFallback className="bg-indigo-950/80 text-lg font-semibold text-indigo-200">
          {getInitials(guest.name)}
        </AvatarFallback>
      </Avatar>
      <div className="mt-3 flex flex-col items-center gap-1 px-3 text-center">
        <p className="text-sm font-medium text-zinc-100 truncate max-w-[180px]">{guest.name}</p>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider",
            guest.status === "on-stage"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-300",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              guest.status === "on-stage" ? "bg-emerald-400" : "bg-amber-400",
            )}
          />
          {guest.status === "on-stage" ? "On Stage" : guest.status === "greenroom" ? "Greenroom" : "Invited"}
        </span>
      </div>

      {/* Guest nameplate */}
      <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-md border border-white/10 bg-zinc-950/80 px-2 py-1 text-[11px] font-medium text-zinc-100 backdrop-blur-md">
        {guest.muted ? (
          <MicOff className="h-3 w-3 text-red-400" />
        ) : (
          <Mic className="h-3 w-3 text-emerald-400" />
        )}
        <span className="truncate max-w-[120px]">{guest.name}</span>
        <span className="text-[10px] font-mono uppercase text-zinc-400">{guest.role}</span>
      </div>
    </div>
  )
}

function VuMeter({ level, muted }: { level: number; muted: boolean }) {
  const segments = 14
  const clamped = muted ? 0 : Math.max(0, Math.min(100, level))
  const activeCount = Math.round((clamped / 100) * segments)

  return (
    <div
      className="flex items-center gap-2 rounded-md border border-white/10 bg-zinc-950/80 px-2.5 py-1.5 backdrop-blur-md"
      aria-label={muted ? "Microphone muted" : `Microphone input level ${Math.round(clamped)}%`}
    >
      {muted ? (
        <MicOff className="h-3.5 w-3.5 shrink-0 text-red-400" />
      ) : (
        <Mic className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
      )}
      <div className="flex h-3 items-end gap-[2px]">
        {Array.from({ length: segments }).map((_, index) => {
          const isLit = index < activeCount
          const ratio = (index + 1) / segments
          const colorClass =
            ratio > 0.85
              ? "bg-red-500"
              : ratio > 0.65
                ? "bg-amber-400"
                : "bg-emerald-400"
          return (
            <span
              key={index}
              className={cn(
                "w-[3px] rounded-full transition-all duration-75",
                isLit ? colorClass : "bg-zinc-700/70",
              )}
              style={{
                height: `${Math.max(35, Math.round(((index + 1) / segments) * 100))}%`,
              }}
            />
          )
        })}
      </div>
      <span className="w-9 text-right font-mono text-[10px] tabular-nums text-zinc-400">
        {muted ? "MUTE" : `${Math.round(clamped)}%`}
      </span>
    </div>
  )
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

export function StudioStage({
  scene,
  cameraStream,
  screenStream,
  cameraEnabled,
  micEnabled,
  audioLevel,
  isRecording,
  recordingSeconds,
  hostName,
  hostImage,
  activeGuests,
  roomId,
  isGuestMode = false,
  className,
}: StudioStageProps) {
  const hasCamera = Boolean(cameraEnabled && cameraStream)
  const hasScreen = Boolean(screenStream)
  const sceneMeta = STUDIO_SCENES.find((s) => s.id === scene) ?? STUDIO_SCENES[0]
  const SceneIcon = getSceneIcon(scene)
  const primaryGuest = activeGuests[0] ?? null

  return (
    <div
      className={cn(
        "relative aspect-video w-full overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-950 shadow-2xl",
        className,
      )}
    >
      {/* Stage Canvas */}
      <div className="h-full w-full">
        {scene === "solo" && (
          <div className="h-full w-full">
            {hasCamera && cameraStream ? (
              <StreamVideo stream={cameraStream} mirrored fit="cover" />
            ) : (
              <CameraOffFallback name={hostName} image={hostImage} />
            )}
          </div>
        )}

        {scene === "screen" && (
          <div className="h-full w-full">
            {hasScreen && screenStream ? (
              <StreamVideo stream={screenStream} fit="contain" className="bg-black" />
            ) : (
              <ScreenEmptyState />
            )}
          </div>
        )}

        {scene === "pip" && (
          <div className="relative h-full w-full">
            {hasScreen && screenStream ? (
              <StreamVideo stream={screenStream} fit="contain" className="bg-black" />
            ) : (
              <ScreenEmptyState />
            )}

            {/* Picture-in-Picture Host Camera Corner Overlay */}
            <div className="absolute bottom-14 right-3 z-10 aspect-video w-[27%] min-w-[136px] max-w-[240px] overflow-hidden rounded-lg border border-white/15 bg-zinc-900 shadow-2xl ring-1 ring-black/60">
              {hasCamera && cameraStream ? (
                <StreamVideo stream={cameraStream} mirrored fit="cover" />
              ) : (
                <CameraOffFallback name={hostName} image={hostImage} compact />
              )}
              <div className="absolute bottom-1.5 left-1.5 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-100 backdrop-blur-sm">
                {hostName}
              </div>
            </div>
          </div>
        )}

        {scene === "split" && (
          <div className="grid h-full w-full grid-cols-1 gap-2.5 bg-zinc-950 p-2.5 pb-14 pt-12 sm:grid-cols-2">
            {/* Host Tile */}
            <div className="relative h-full w-full overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
              {hasCamera && cameraStream ? (
                <StreamVideo stream={cameraStream} mirrored fit="cover" />
              ) : (
                <CameraOffFallback name={hostName} image={hostImage} />
              )}
              <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-md border border-white/10 bg-zinc-950/80 px-2 py-1 text-[11px] font-medium text-zinc-100 backdrop-blur-md">
                {micEnabled ? (
                  <Mic className="h-3 w-3 text-emerald-400" />
                ) : (
                  <MicOff className="h-3 w-3 text-red-400" />
                )}
                <span className="truncate max-w-[120px]">{hostName}</span>
                <span className="text-[10px] font-mono uppercase text-zinc-400">
                  {isGuestMode ? "Guest" : "Host"}
                </span>
              </div>
            </div>

            {/* Guest Tile(s) */}
            {primaryGuest ? (
              <GuestTile guest={primaryGuest} />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center rounded-lg border border-dashed border-zinc-700/80 bg-zinc-900/50 px-5 text-center select-none">
                <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-400">
                  <Users className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-zinc-200">Open Guest Slot</p>
                <p className="mt-1 max-w-[220px] text-xs text-zinc-400">
                  Add a guest in the Guest Invite panel or share your room link to appear side-by-side.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top HUD Overlay */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 via-black/25 to-transparent px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-zinc-950/80 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-100 backdrop-blur-md">
            <SceneIcon className="h-3 w-3 text-primary" />
            {sceneMeta.label}
          </span>
          {hasScreen && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300 backdrop-blur-md">
              <Monitor className="h-3 w-3" />
              Screen Live
            </span>
          )}
          {isGuestMode && roomId && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-indigo-200 backdrop-blur-md">
              Guest • {roomId}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isRecording ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-red-500/40 bg-red-600/20 px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-red-200 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              REC {formatTimer(recordingSeconds)}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-950/75 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-400 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" />
              Standby
            </span>
          )}
        </div>
      </div>

      {/* Bottom HUD Overlay */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-2 rounded-md border border-white/10 bg-zinc-950/80 px-2.5 py-1 text-xs font-medium text-zinc-100 backdrop-blur-md">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                hasCamera || micEnabled || hasScreen ? "bg-emerald-400" : "bg-zinc-500",
              )}
            />
            <span className="truncate max-w-[160px]">{hostName}</span>
            {activeGuests.length > 0 && (
              <span className="border-l border-white/15 pl-2 font-mono text-[10px] text-zinc-400">
                +{activeGuests.length} {activeGuests.length === 1 ? "guest" : "guests"}
              </span>
            )}
          </div>
        </div>

        <VuMeter level={audioLevel} muted={!micEnabled} />
      </div>
    </div>
  )
}
