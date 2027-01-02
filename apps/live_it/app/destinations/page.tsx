"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useSession } from "next-auth/react"
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Layers,
  Lock,
  Plus,
  Radio,
  Server,
  ShieldCheck,
  Trash2,
  Tv,
  Unlink,
  Youtube,
  Zap,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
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
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

type DestinationPlatform =
  | "youtube"
  | "twitch"
  | "kick"
  | "facebook"
  | "linkedin"
  | "custom_rtmp"

interface Destination {
  id: string
  platform: DestinationPlatform
  label: string
  rtmpUrl: string
  isEnabled: boolean
  hasKey: boolean
  maskedKey: string | null
  lastConnectedAt: string | null
  createdAt: string
  updatedAt: string
}

interface PlatformMeta {
  id: DestinationPlatform
  name: string
  shortName: string
  defaultRtmpUrl: string
  placeholderLabel: string
  badgeClass: string
  dotClass: string
}

const PLATFORMS: PlatformMeta[] = [
  {
    id: "youtube",
    name: "YouTube Live",
    shortName: "YouTube",
    defaultRtmpUrl: "rtmps://a.rtmps.youtube.com/live2",
    placeholderLabel: "YouTube Main Channel",
    badgeClass: "border-red-500/30 bg-red-500/10 text-red-400",
    dotClass: "bg-red-500",
  },
  {
    id: "twitch",
    name: "Twitch",
    shortName: "Twitch",
    defaultRtmpUrl: "rtmps://live.twitch.tv/app",
    placeholderLabel: "Twitch Primary",
    badgeClass: "border-purple-500/30 bg-purple-500/10 text-purple-400",
    dotClass: "bg-purple-500",
  },
  {
    id: "kick",
    name: "Kick",
    shortName: "Kick",
    defaultRtmpUrl: "rtmps://fa723fc1b171.global-contribute.live-video.net/app",
    placeholderLabel: "Kick Live",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    dotClass: "bg-emerald-500",
  },
  {
    id: "facebook",
    name: "Facebook Live",
    shortName: "Facebook",
    defaultRtmpUrl: "rtmps://live-api-s.facebook.com:443/rtmp",
    placeholderLabel: "Facebook Page",
    badgeClass: "border-blue-500/30 bg-blue-500/10 text-blue-400",
    dotClass: "bg-blue-500",
  },
  {
    id: "linkedin",
    name: "LinkedIn Live",
    shortName: "LinkedIn",
    defaultRtmpUrl: "rtmps://1-rtmp.prod.linkedin.com:1935/live",
    placeholderLabel: "LinkedIn Company Live",
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-400",
    dotClass: "bg-sky-500",
  },
  {
    id: "custom_rtmp",
    name: "Custom RTMP",
    shortName: "Custom RTMP",
    defaultRtmpUrl: "",
    placeholderLabel: "Custom Ingest Server",
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    dotClass: "bg-amber-500",
  },
]

const MANUAL_PLATFORMS: PlatformMeta[] = PLATFORMS.filter(
  (p) => p.id === "facebook" || p.id === "linkedin" || p.id === "custom_rtmp",
)

const PLATFORM_MAP = new Map<DestinationPlatform, PlatformMeta>(
  PLATFORMS.map((p) => [p.id, p]),
)

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Never connected"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "Never connected"
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const DESTINATIONS_CACHE_PREFIX = "permarelay:destinations:"

interface DestinationsCachePayload {
  destinations: Destination[]
  connectedOAuth: { youtube: boolean; twitch: boolean; kick: boolean }
  planLimit: { planName: string; maxActiveDestinations: number }
}

function readDestinationsCache(userId: string): DestinationsCachePayload | null {
  if (typeof window === "undefined" || !userId) return null
  try {
    const raw = window.sessionStorage.getItem(`${DESTINATIONS_CACHE_PREFIX}${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<DestinationsCachePayload>
    if (!Array.isArray(parsed.destinations) || !parsed.connectedOAuth || !parsed.planLimit) {
      return null
    }
    return parsed as DestinationsCachePayload
  } catch {
    return null
  }
}

function writeDestinationsCache(userId: string, payload: DestinationsCachePayload) {
  if (typeof window === "undefined" || !userId) return
  try {
    window.sessionStorage.setItem(
      `${DESTINATIONS_CACHE_PREFIX}${userId}`,
      JSON.stringify(payload),
    )
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export default function DestinationsPage() {
  const { data: session } = useSession()
  const userId = session?.user?.id ?? ""
  const { toast } = useToast()
  const [destinations, setDestinations] = useState<Destination[]>([])
  const [connectedOAuth, setConnectedOAuth] = useState({
    youtube: false,
    twitch: false,
    kick: false,
  })
  const [planLimit, setPlanLimit] = useState({
    planName: "Free",
    maxActiveDestinations: 1,
  })
  const [loading, setLoading] = useState(true)
  const [hasHydratedCache, setHasHydratedCache] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Destination | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [disconnectingProvider, setDisconnectingProvider] = useState<
    "youtube" | "twitch" | "kick" | null
  >(null)

  // Form state (manual RTMP is for platforms without 1-click OAuth)
  const [platform, setPlatform] = useState<DestinationPlatform>("facebook")
  const [label, setLabel] = useState("")
  const [rtmpUrl, setRtmpUrl] = useState(PLATFORM_MAP.get("facebook")!.defaultRtmpUrl)
  const [streamKey, setStreamKey] = useState("")
  const [showKey, setShowKey] = useState(false)

  const selectedMeta = useMemo(
    () => PLATFORM_MAP.get(platform) ?? PLATFORMS[0],
    [platform],
  )

  const activeCount = useMemo(
    () => destinations.filter((d) => d.isEnabled).length,
    [destinations],
  )

  useEffect(() => {
    if (!userId) return
    const cached = readDestinationsCache(userId)
    if (cached) {
      setDestinations(cached.destinations)
      setConnectedOAuth(cached.connectedOAuth)
      setPlanLimit(cached.planLimit)
      setHasHydratedCache(true)
      setLoading(false)
    }
  }, [userId])

  const loadDestinations = useCallback(async () => {
    try {
      const res = await fetch("/api/destinations", { cache: "no-store" })
      if (!res.ok) throw new Error("Failed to load destinations")
      const data = await res.json()
      const nextDestinations: Destination[] = Array.isArray(data.destinations)
        ? data.destinations
        : []
      const nextOAuth = {
        youtube: Boolean(data.connectedOAuth?.youtube),
        twitch: Boolean(data.connectedOAuth?.twitch),
        kick: Boolean(data.connectedOAuth?.kick),
      }
      const nextPlanLimit = {
        planName: String(data.planLimit?.planName ?? "Free"),
        maxActiveDestinations: Number(data.planLimit?.maxActiveDestinations ?? 1),
      }
      setDestinations(nextDestinations)
      setConnectedOAuth(nextOAuth)
      setPlanLimit(nextPlanLimit)
      setHasHydratedCache(true)
      if (userId) {
        writeDestinationsCache(userId, {
          destinations: nextDestinations,
          connectedOAuth: nextOAuth,
          planLimit: nextPlanLimit,
        })
      }
    } catch (err) {
      toast({
        title: "Could not load destinations",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }, [toast, userId])

  useEffect(() => {
    void loadDestinations()
  }, [loadDestinations])

  useEffect(() => {
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const twitchStatus = params.get("twitch")
    const twitchError = params.get("twitch_error")
    const kickStatus = params.get("kick")
    const kickError = params.get("kick_error")
    if (!twitchStatus && !twitchError && !kickStatus && !kickError) return

    if (twitchStatus === "connected") {
      toast({
        title: "Twitch channel connected",
        description: "Your Twitch channel is synced and enabled for multistreaming.",
      })
    } else if (twitchStatus === "connected_paused") {
      toast({
        title: "Twitch channel saved (paused)",
        description:
          "Your Twitch channel was saved, but your active destination limit is full. Disable another channel or upgrade on Billing & Plans to enable it.",
      })
    } else if (twitchError) {
      const errorMessages: Record<string, string> = {
        not_configured: "Twitch OAuth is not configured on this server yet.",
        access_denied: "Twitch authorization was cancelled before completing.",
        no_channel: "No Twitch channel was found on that account.",
        stream_key_failed: "Connected to Twitch, but failed to retrieve your RTMP stream key.",
        oauth_failed: "Could not complete Twitch sign-in. Please try again.",
      }
      toast({
        title: "Twitch connection failed",
        description: errorMessages[twitchError] ?? errorMessages.oauth_failed,
        variant: "destructive",
      })
    }

    if (kickStatus === "connected") {
      toast({
        title: "Kick channel connected",
        description: "Your Kick RTMP stream key has been encrypted and enabled for multistreaming.",
      })
    } else if (kickStatus === "connected_paused") {
      toast({
        title: "Kick channel saved (paused)",
        description:
          "Your Kick key was saved, but your active destination limit is full. Disable another destination or upgrade on Billing & Plans to enable it.",
      })
    } else if (kickError) {
      const kickErrorMessages: Record<string, string> = {
        not_configured: "Kick OAuth is not configured on this server yet.",
        access_denied: "Kick authorization was cancelled before completing.",
        no_channel: "No Kick channel was found on that account.",
        stream_key_failed: "Connected to Kick, but failed to retrieve your RTMP stream key.",
        oauth_failed: "Could not complete Kick sign-in. Please try again.",
      }
      toast({
        title: "Kick connection failed",
        description: kickErrorMessages[kickError] ?? kickErrorMessages.oauth_failed,
        variant: "destructive",
      })
    }

    params.delete("twitch")
    params.delete("twitch_error")
    params.delete("kick")
    params.delete("kick_error")
    const nextSearch = params.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`
    window.history.replaceState({}, "", nextUrl)
  }, [toast])

  function handlePlatformChange(next: DestinationPlatform) {
    setPlatform(next)
    const meta = PLATFORM_MAP.get(next)
    setRtmpUrl(meta?.defaultRtmpUrl ?? "")
  }

  async function handleDisconnectOAuth(provider: "youtube" | "twitch" | "kick") {
    const labelMap = { youtube: "YouTube", twitch: "Twitch", kick: "Kick" } as const
    setDisconnectingProvider(provider)
    try {
      const res = await fetch(`/api/oauth/${provider}/disconnect`, {
        method: "POST",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? `Failed to disconnect ${labelMap[provider]}`)
      setConnectedOAuth((prev) => ({ ...prev, [provider]: false }))
      toast({
        title: `${labelMap[provider]} disconnected`,
        description: `Your ${labelMap[provider]} account connection has been removed.`,
      })
      await loadDestinations()
    } catch (err) {
      toast({
        title: `Could not disconnect ${labelMap[provider]}`,
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setDisconnectingProvider(null)
    }
  }

  async function handleAddDestination(e: React.FormEvent) {
    e.preventDefault()
    if (!label.trim() || !rtmpUrl.trim() || !streamKey.trim()) return
    setSubmitting(true)
    try {
      const res = await fetch("/api/destinations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platform,
          label: label.trim(),
          rtmpUrl: rtmpUrl.trim(),
          streamKey: streamKey.trim(),
          isEnabled: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Failed to save destination")

      setDestinations((prev) => [data.destination, ...prev])
      setLabel("")
      setStreamKey("")
      setShowKey(false)
      toast({
        title: "Destination added",
        description: `${data.destination.label} is armed for multistreaming.`,
      })
    } catch (err) {
      toast({
        title: "Unable to add destination",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleToggle(dest: Destination, nextEnabled: boolean) {
    setTogglingId(dest.id)
    setDestinations((prev) =>
      prev.map((item) =>
        item.id === dest.id ? { ...item, isEnabled: nextEnabled } : item,
      ),
    )
    try {
      const res = await fetch(`/api/destinations/${dest.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isEnabled: nextEnabled }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Failed to update destination")
      setDestinations((prev) =>
        prev.map((item) => (item.id === dest.id ? data.destination : item)),
      )
    } catch (err) {
      // Revert optimistic toggle
      setDestinations((prev) =>
        prev.map((item) =>
          item.id === dest.id ? { ...item, isEnabled: dest.isEnabled } : item,
        ),
      )
      toast({
        title: "Could not update destination",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setTogglingId(null)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/destinations/${deleteTarget.id}`, {
        method: "DELETE",
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Failed to delete destination")
      setDestinations((prev) => prev.filter((item) => item.id !== deleteTarget.id))
      toast({
        title: "Destination removed",
        description: `${deleteTarget.label} and its encrypted key were deleted.`,
      })
      setDeleteTarget(null)
    } catch (err) {
      toast({
        title: "Could not delete destination",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AuthGuard>
      <AppShell
        title="Destinations"
        description="Connect YouTube, Twitch, or Kick in one click, or add Facebook, LinkedIn, and custom broadcast channels."
        headerActions={
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary/70 px-3 py-1 font-mono text-[11px]">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                activeCount > 0 ? "bg-emerald-500" : "bg-muted-foreground/50",
              )}
            />
            <span className="text-foreground font-semibold">{activeCount}</span>
            <span className="text-muted-foreground">
              {activeCount === 1 ? "destination armed" : "destinations armed"}
            </span>
          </div>
        }
      >
        <div className="space-y-6">
          {/* 1-Click OAuth Channel Connectors (YouTube + Twitch + Kick) */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="border-red-500/30 bg-red-500/5">
              <CardContent className="flex flex-col justify-between gap-4 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/15 text-red-400">
                    <Youtube className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">YouTube Live</p>
                      {connectedOAuth.youtube && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs"
                        >
                          Connected
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {connectedOAuth.youtube
                        ? "Synced automatically from your connected YouTube channel."
                        : "Connect your YouTube channel in one click — no manual stream key needed."}
                    </p>
                  </div>
                </div>
                {loading && !hasHydratedCache ? (
                  <Skeleton className="h-9 w-full rounded-md" />
                ) : connectedOAuth.youtube ? (
                  <div className="flex items-center gap-2">
                    <Button asChild variant="outline" size="sm" className="flex-1 gap-1.5 min-w-0">
                      <a href="/api/oauth/youtube/connect">
                        <Zap className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Reconnect</span>
                      </a>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disconnectingProvider === "youtube"}
                      onClick={() => void handleDisconnectOAuth("youtube")}
                      className="shrink-0 gap-1.5 border-destructive/40 text-rose-300 hover:bg-destructive/15 hover:text-rose-200"
                    >
                      <Unlink className="h-3.5 w-3.5 shrink-0" />
                      {disconnectingProvider === "youtube" ? "Disconnecting…" : "Disconnect"}
                    </Button>
                  </div>
                ) : (
                  <Button asChild className="w-full gap-2">
                    <a href="/api/oauth/youtube/connect">
                      <Zap className="h-4 w-4" />
                      Connect YouTube
                    </a>
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card className="border-purple-500/30 bg-purple-500/5">
              <CardContent className="flex flex-col justify-between gap-4 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-purple-500/30 bg-purple-500/15 text-purple-400">
                    <Tv className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">Twitch</p>
                      {connectedOAuth.twitch && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs"
                        >
                          Connected
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {connectedOAuth.twitch
                        ? "Your Twitch channel is synced and ready for multistreaming."
                        : "Sign in with Twitch to connect your channel in one click."}
                    </p>
                  </div>
                </div>
                {loading && !hasHydratedCache ? (
                  <Skeleton className="h-9 w-full rounded-md" />
                ) : connectedOAuth.twitch ? (
                  <div className="flex items-center gap-2">
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5 min-w-0 border-purple-500/40 hover:bg-purple-500/15"
                    >
                      <a href="/api/oauth/twitch/connect">
                        <Zap className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Reconnect</span>
                      </a>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disconnectingProvider === "twitch"}
                      onClick={() => void handleDisconnectOAuth("twitch")}
                      className="shrink-0 gap-1.5 border-destructive/40 text-rose-300 hover:bg-destructive/15 hover:text-rose-200"
                    >
                      <Unlink className="h-3.5 w-3.5 shrink-0" />
                      {disconnectingProvider === "twitch" ? "Disconnecting…" : "Disconnect"}
                    </Button>
                  </div>
                ) : (
                  <Button
                    asChild
                    className="w-full gap-2 bg-purple-600 text-white hover:bg-purple-500"
                  >
                    <a href="/api/oauth/twitch/connect">
                      <Zap className="h-4 w-4" />
                      Connect Twitch
                    </a>
                  </Button>
                )}
              </CardContent>
            </Card>

            <Card className="border-emerald-500/30 bg-emerald-500/5">
              <CardContent className="flex flex-col justify-between gap-4 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                    <Radio className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">Kick</p>
                      {connectedOAuth.kick && (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs"
                        >
                          Connected
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {connectedOAuth.kick
                        ? "Your Kick channel is synced and ready for multistreaming."
                        : "Sign in with Kick to connect your channel in one click."}
                    </p>
                  </div>
                </div>
                {loading && !hasHydratedCache ? (
                  <Skeleton className="h-9 w-full rounded-md" />
                ) : connectedOAuth.kick ? (
                  <div className="flex items-center gap-2">
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5 min-w-0 border-emerald-500/40 hover:bg-emerald-500/15"
                    >
                      <a href="/api/oauth/kick/connect">
                        <Zap className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Reconnect</span>
                      </a>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disconnectingProvider === "kick"}
                      onClick={() => void handleDisconnectOAuth("kick")}
                      className="shrink-0 gap-1.5 border-destructive/40 text-rose-300 hover:bg-destructive/15 hover:text-rose-200"
                    >
                      <Unlink className="h-3.5 w-3.5 shrink-0" />
                      {disconnectingProvider === "kick" ? "Disconnecting…" : "Disconnect"}
                    </Button>
                  </div>
                ) : (
                  <Button
                    asChild
                    className="w-full gap-2 bg-emerald-600 text-white hover:bg-emerald-500"
                  >
                    <a href="/api/oauth/kick/connect">
                      <Zap className="h-4 w-4" />
                      Connect Kick
                    </a>
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Multistream Status Banner */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="border-border bg-card">
              <CardContent className="flex items-center justify-between p-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Active Channels</p>
                  {loading && !hasHydratedCache ? (
                    <Skeleton className="h-8 w-24 rounded-md" />
                  ) : (
                    <>
                      <p className="text-2xl font-semibold tracking-tight text-foreground">
                        {activeCount}
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          / {planLimit.maxActiveDestinations} active
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {planLimit.planName} plan &middot; {destinations.length} saved
                      </p>
                    </>
                  )}
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                  <Layers className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardContent className="flex items-center justify-between p-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Cloud Multistream</p>
                  <p className="text-sm font-medium text-foreground">
                    Broadcast to {Math.max(activeCount, 1)}{" "}
                    {Math.max(activeCount, 1) === 1 ? "channel" : "channels"} at once
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Runs directly from the cloud
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-secondary/70 text-foreground">
                  <Zap className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardContent className="flex items-center justify-between p-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Channel Security</p>
                  <p className="text-sm font-medium text-foreground">Private &amp; Protected</p>
                  <p className="text-xs text-muted-foreground">
                    Credentials stay hidden after saving
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
            {/* Add Other Platform Form */}
            <Card className="h-fit border-border bg-card">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="h-4 w-4 text-primary" />
                  Other Platforms &amp; Custom Destinations
                </CardTitle>
                <CardDescription className="text-xs">
                  Use 1-click Connect above for YouTube, Twitch, and Kick. Add Facebook, LinkedIn,
                  or any custom server below.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAddDestination} className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-xs">Platform</Label>
                    <div className="grid grid-cols-3 gap-2">
                      {MANUAL_PLATFORMS.map((item) => {
                        const selected = platform === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handlePlatformChange(item.id)}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors",
                              selected
                                ? "border-primary bg-primary/10 text-foreground"
                                : "border-border bg-background/60 text-muted-foreground hover:border-border/80 hover:bg-secondary/60 hover:text-foreground",
                            )}
                          >
                            <span className={cn("h-2 w-2 shrink-0 rounded-full", item.dotClass)} />
                            <span className="truncate">{item.shortName}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="dest-label" className="text-xs">
                      Channel Label
                    </Label>
                    <Input
                      id="dest-label"
                      value={label}
                      maxLength={100}
                      onChange={(e) => setLabel(e.target.value)}
                      placeholder={selectedMeta.placeholderLabel}
                      className="bg-background"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="dest-rtmp" className="text-xs">
                        Server URL
                      </Label>
                      {selectedMeta.defaultRtmpUrl && (
                        <span className="font-mono text-xs text-muted-foreground">
                          Auto-filled
                        </span>
                      )}
                    </div>
                    <Input
                      id="dest-rtmp"
                      value={rtmpUrl}
                      maxLength={500}
                      onChange={(e) => setRtmpUrl(e.target.value)}
                      placeholder="rtmps://ingest.example.com/live"
                      className="bg-background font-mono text-xs"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="dest-key" className="text-xs">
                      Stream Key
                    </Label>
                    <div className="relative">
                      <Input
                        id="dest-key"
                        type={showKey ? "text" : "password"}
                        value={streamKey}
                        maxLength={300}
                        onChange={(e) => setStreamKey(e.target.value)}
                        placeholder="Paste secret stream key"
                        className="bg-background pr-10 font-mono text-xs"
                        autoComplete="off"
                        required
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        onClick={() => setShowKey((prev) => !prev)}
                        aria-label={showKey ? "Hide stream key" : "Show stream key"}
                      >
                        {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Lock className="h-3 w-3 shrink-0 text-emerald-400" />
                      Encrypted on the server before storage; never displayed again.
                    </p>
                  </div>

                  <Button
                    type="submit"
                    className="w-full gap-2"
                    disabled={submitting || !label.trim() || !rtmpUrl.trim() || !streamKey.trim()}
                  >
                    <Radio className="h-4 w-4" />
                    {submitting ? "Encrypting & Saving…" : `Add ${selectedMeta.shortName} Destination`}
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* Configured Destinations List */}
            <div className="min-w-0 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Configured Channels
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Toggle channels on or off to control where your next multistream fans out.
                  </p>
                </div>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {activeCount} ON · {destinations.length - activeCount} OFF
                </Badge>
              </div>

              {loading && (
                <Card className="border-border bg-card">
                  <CardContent className="py-12 text-center text-xs text-muted-foreground">
                    Loading stream destinations…
                  </CardContent>
                </Card>
              )}

              {!loading && destinations.length === 0 && (
                <Card className="border-dashed border-border bg-card/50">
                  <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground">
                      <Tv className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">
                        No stream destinations yet
                      </p>
                      <p className="max-w-sm text-xs text-muted-foreground">
                        Add YouTube, Twitch, Kick, Facebook, LinkedIn, or any custom RTMP endpoint to broadcast everywhere from a single cloud relay.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}

              <div className="space-y-3">
                {destinations.map((dest) => {
                  const meta = PLATFORM_MAP.get(dest.platform) ?? PLATFORMS[PLATFORMS.length - 1]
                  return (
                    <Card
                      key={dest.id}
                      className={cn(
                        "border-border bg-card transition-colors",
                        dest.isEnabled
                          ? "border-border hover:border-primary/40"
                          : "opacity-70",
                      )}
                    >
                      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn("h-2 w-2 shrink-0 rounded-full", meta.dotClass)}
                            />
                            <span className="truncate text-sm font-semibold text-foreground">
                              {dest.label}
                            </span>
                            <Badge
                              variant="outline"
                              className={cn(
                                "font-mono text-[10px] uppercase tracking-wider",
                                meta.badgeClass,
                              )}
                            >
                              {meta.shortName}
                            </Badge>
                            {dest.isEnabled ? (
                              <Badge
                                variant="outline"
                                className="border-emerald-500/30 bg-emerald-500/10 font-mono text-[10px] uppercase text-emerald-400"
                              >
                                Armed
                              </Badge>
                            ) : (
                              <Badge
                                variant="secondary"
                                className="font-mono text-[10px] uppercase text-muted-foreground"
                              >
                                Paused
                              </Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                              {dest.platform === "custom_rtmp" ? (
                                <Server className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Globe className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span className="truncate">{dest.rtmpUrl}</span>
                            </span>
                            <span className="flex items-center gap-1 font-mono text-[11px]">
                              <KeyRound className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                              {dest.hasKey ? dest.maskedKey : "No key"}
                            </span>
                            <span className="flex items-center gap-1 text-[11px]">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {formatTimestamp(dest.lastConnectedAt)}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-border/60 pt-3 sm:border-t-0 sm:pt-0">
                          <div className="flex items-center gap-2">
                            <Label
                              htmlFor={`switch-${dest.id}`}
                              className="cursor-pointer font-mono text-[11px] text-muted-foreground"
                            >
                              {dest.isEnabled ? "Enabled" : "Disabled"}
                            </Label>
                            <Switch
                              id={`switch-${dest.id}`}
                              checked={dest.isEnabled}
                              disabled={togglingId === dest.id}
                              onCheckedChange={(checked) => void handleToggle(dest, checked)}
                              aria-label={`Toggle ${dest.label}`}
                            />
                          </div>

                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-8 w-8 bg-transparent text-muted-foreground hover:border-destructive/50 hover:text-destructive"
                            aria-label={`Delete ${dest.label}`}
                            onClick={() => setDeleteTarget(dest)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Delete Confirmation Dialog */}
        <AlertDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open && !deleting) setDeleteTarget(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete stream destination?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently remove{" "}
                <span className="font-medium text-foreground">
                  {deleteTarget?.label}
                </span>{" "}
                and its encrypted stream key. Future multistreams will no longer fan out to this channel.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault()
                  void handleConfirmDelete()
                }}
                disabled={deleting}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleting ? "Deleting…" : "Delete destination"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </AppShell>
    </AuthGuard>
  )
}
