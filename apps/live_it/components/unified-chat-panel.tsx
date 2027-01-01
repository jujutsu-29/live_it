"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Tv,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { ChatMessageDeduper } from "@/lib/chat/dedupe"
import { MAX_REPLY_MESSAGE_LENGTH } from "@/lib/chat/sanitize"
import type {
  ChatDestinationCapability,
  ChatPlatform,
  ChatPlatformError,
  ChatReplyResult,
  UnifiedChatFeedResponse,
  UnifiedChatMessage,
} from "@/lib/chat/types"
import { cn } from "@/lib/utils"

interface PlatformStyle {
  label: string
  shortLabel: string
  badgeClass: string
  dotClass: string
}

const PLATFORM_STYLES: Record<ChatPlatform, PlatformStyle> = {
  youtube: {
    label: "YouTube Live",
    shortLabel: "YouTube",
    badgeClass: "border-red-500/30 bg-red-500/10 text-red-400",
    dotClass: "bg-red-500",
  },
  twitch: {
    label: "Twitch",
    shortLabel: "Twitch",
    badgeClass: "border-purple-500/30 bg-purple-500/10 text-purple-400",
    dotClass: "bg-purple-500",
  },
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "--:--"
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export function UnifiedChatPanel() {
  const { toast } = useToast()
  const deduperRef = useRef(new ChatMessageDeduper())
  const cursorsRef = useRef<Record<string, string>>({})
  const liveChatIdsRef = useRef<Record<string, string>>({})
  const feedEndRef = useRef<HTMLDivElement | null>(null)

  const [messages, setMessages] = useState<UnifiedChatMessage[]>([])
  const [destinations, setDestinations] = useState<ChatDestinationCapability[]>([])
  const [platformErrors, setPlatformErrors] = useState<ChatPlatformError[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [autoPoll, setAutoPoll] = useState(true)
  const [pollIntervalMs, setPollIntervalMs] = useState(5000)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null)

  const [platformFilter, setPlatformFilter] = useState<"all" | ChatPlatform>("all")
  const [selectedDestinationId, setSelectedDestinationId] = useState<string>("")
  const [replyText, setReplyText] = useState("")
  const [sending, setSending] = useState(false)
  const [rateLimitUntilMs, setRateLimitUntilMs] = useState<number | null>(null)

  const selectedDestination = useMemo(
    () => destinations.find((d) => d.destinationId === selectedDestinationId) ?? null,
    [destinations, selectedDestinationId],
  )

  const filteredMessages = useMemo(() => {
    if (platformFilter === "all") return messages
    return messages.filter((msg) => msg.source === platformFilter)
  }, [messages, platformFilter])

  const countsByPlatform = useMemo(() => {
    let youtube = 0
    let twitch = 0
    for (const msg of messages) {
      if (msg.source === "youtube") youtube += 1
      else if (msg.source === "twitch") twitch += 1
    }
    return { all: messages.length, youtube, twitch }
  }, [messages])

  const replyReadyCount = useMemo(
    () => destinations.filter((d) => d.canReply).length,
    [destinations],
  )

  const fetchFeed = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true)
    try {
      const params = new URLSearchParams()
      if (Object.keys(cursorsRef.current).length > 0) {
        params.set("cursors", JSON.stringify(cursorsRef.current))
      }
      if (Object.keys(liveChatIdsRef.current).length > 0) {
        params.set("liveChatIds", JSON.stringify(liveChatIdsRef.current))
      }

      const qs = params.toString()
      const res = await fetch(`/api/chat${qs ? `?${qs}` : ""}`, {
        cache: "no-store",
      })
      const data = (await res.json().catch(() => null)) as
        | (UnifiedChatFeedResponse & { error?: string })
        | null

      if (!res.ok || !data) {
        throw new Error(data?.error ?? "Unable to load unified chat feed.")
      }

      if (data.cursors) {
        cursorsRef.current = { ...cursorsRef.current, ...data.cursors }
      }

      const nextLiveIds: Record<string, string> = { ...liveChatIdsRef.current }
      for (const dest of data.destinations ?? []) {
        if (dest.liveChatId) {
          nextLiveIds[dest.destinationId] = dest.liveChatId
        }
      }
      liveChatIdsRef.current = nextLiveIds

      const merged = deduperRef.current.merge(data.messages ?? [])
      setMessages(merged.all)
      setDestinations(data.destinations ?? [])
      setPlatformErrors(data.errors ?? [])
      setPollIntervalMs(Math.max(3000, data.nextPollMs || 5000))
      setLastSyncedAt(data.fetchedAt ?? new Date().toISOString())
      setFetchError(null)

      setSelectedDestinationId((prev) => {
        const list = data.destinations ?? []
        if (prev && list.some((d) => d.destinationId === prev)) return prev
        const firstWritable = list.find((d) => d.canReply)
        return firstWritable?.destinationId ?? list[0]?.destinationId ?? ""
      })
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "Unable to load unified chat feed.")
    } finally {
      setLoading(false)
      if (isManual) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void fetchFeed(false)
  }, [fetchFeed])

  useEffect(() => {
    if (!autoPoll) return
    const timer = window.setInterval(() => {
      void fetchFeed(false)
    }, pollIntervalMs)
    return () => window.clearInterval(timer)
  }, [autoPoll, pollIntervalMs, fetchFeed])

  useEffect(() => {
    if (!rateLimitUntilMs) return
    const remaining = rateLimitUntilMs - Date.now()
    if (remaining <= 0) {
      setRateLimitUntilMs(null)
      return
    }
    const timer = window.setTimeout(() => setRateLimitUntilMs(null), remaining)
    return () => window.clearTimeout(timer)
  }, [rateLimitUntilMs])

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [filteredMessages.length])

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedDestination || !selectedDestination.canReply) return
    const trimmed = replyText.trim()
    if (!trimmed) return

    setSending(true)
    try {
      const res = await fetch("/api/chat/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destinationId: selectedDestination.destinationId,
          message: trimmed,
          liveChatId:
            selectedDestination.liveChatId ??
            liveChatIdsRef.current[selectedDestination.destinationId],
        }),
      })

      const data = (await res.json().catch(() => null)) as ChatReplyResult | null

      if (!res.ok || !data?.ok) {
        if (res.status === 429 && data?.retryAfterMs) {
          setRateLimitUntilMs(Date.now() + data.retryAfterMs)
        }
        if (data && data.canReply === false) {
          setDestinations((prev) =>
            prev.map((d) =>
              d.destinationId === selectedDestination.destinationId
                ? {
                    ...d,
                    canReply: false,
                    readOnlyReason: data.readOnlyReason ?? d.readOnlyReason,
                    readOnlyMessage: data.error ?? d.readOnlyMessage,
                  }
                : d,
            ),
          )
        }
        toast({
          title:
            res.status === 429
              ? "Rate limit reached"
              : res.status === 401
                ? "Authorization expired"
                : "Could not send reply",
          description: data?.error ?? "The destination rejected this reply.",
          variant: "destructive",
        })
        return
      }

      if (data.sentMessage) {
        const merged = deduperRef.current.merge([data.sentMessage])
        setMessages(merged.all)
      }

      setReplyText("")
      toast({
        title: `Reply sent to ${selectedDestination.label}`,
        description: `Delivered exclusively to ${PLATFORM_STYLES[selectedDestination.platform].shortLabel}.`,
      })
    } catch (err) {
      toast({
        title: "Network error",
        description: err instanceof Error ? err.message : "Failed to send reply.",
        variant: "destructive",
      })
    } finally {
      setSending(false)
    }
  }

  const isRateLimited = Boolean(rateLimitUntilMs && rateLimitUntilMs > Date.now())
  const composerDisabled =
    !selectedDestination || !selectedDestination.canReply || sending || isRateLimited

  return (
    <div className="space-y-6">
      {/* Summary Metrics */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-border bg-card">
          <CardContent className="flex items-center justify-between p-4">
            <div className="space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Connected Chat Channels
              </p>
              <p className="text-2xl font-semibold tracking-tight text-foreground">
                {destinations.length}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  ({replyReadyCount} reply-ready)
                </span>
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
              <Radio className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="flex items-center justify-between p-4">
            <div className="space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Unified Messages
              </p>
              <p className="text-2xl font-semibold tracking-tight text-foreground">
                {countsByPlatform.all}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  YT {countsByPlatform.youtube} · TW {countsByPlatform.twitch}
                </span>
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-secondary/70 text-foreground">
              <MessageSquare className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="flex items-center justify-between p-4">
            <div className="space-y-1">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                Safety & Isolation
              </p>
              <p className="text-sm font-medium text-foreground">Sanitized · Single-Channel Reply</p>
              <p className="text-[11px] text-muted-foreground">
                {lastSyncedAt
                  ? `Last synced ${formatMessageTime(lastSyncedAt)}`
                  : "Awaiting first sync"}
              </p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Studio Grid */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,320px)_1fr]">
        {/* Left Rail: Connected Channels & Capabilities */}
        <Card className="h-fit border-border bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Chat Channels</CardTitle>
            <CardDescription className="text-xs">
              Select a destination to target replies. Channels without write scope stay read-only.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading && (
              <p className="py-6 text-center text-xs text-muted-foreground">
                Checking connected channels…
              </p>
            )}

            {!loading && destinations.length === 0 && (
              <div className="rounded-lg border border-dashed border-border bg-background/40 p-4 text-center space-y-2.5">
                <Tv className="mx-auto h-6 w-6 text-muted-foreground" />
                <p className="text-xs font-medium text-foreground">No chat channels configured</p>
                <p className="text-[11px] text-muted-foreground">
                  Add a YouTube or Twitch destination and connect OAuth to unify live chat.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                    <Link href="/destinations">Destinations</Link>
                  </Button>
                  <Button asChild size="sm" variant="secondary" className="h-7 text-xs">
                    <Link href="/profile">Connect OAuth</Link>
                  </Button>
                </div>
              </div>
            )}

            {destinations.map((dest) => {
              const style = PLATFORM_STYLES[dest.platform]
              const isSelected = dest.destinationId === selectedDestinationId
              return (
                <button
                  key={dest.destinationId}
                  type="button"
                  onClick={() => setSelectedDestinationId(dest.destinationId)}
                  className={cn(
                    "w-full rounded-lg border p-3 text-left transition-colors space-y-2",
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background/50 hover:border-border/80 hover:bg-secondary/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", style.dotClass)} />
                      <span className="truncate text-xs font-semibold text-foreground">
                        {dest.label}
                      </span>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn("shrink-0 font-mono text-[10px] uppercase", style.badgeClass)}
                    >
                      {style.shortLabel}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {dest.canReply ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        Reply Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-400">
                        <Lock className="h-3 w-3" />
                        Read-Only
                      </span>
                    )}

                    {isSelected && (
                      <span className="font-mono text-[10px] text-primary">Selected</span>
                    )}
                  </div>

                  {!dest.canReply && dest.readOnlyMessage && (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {dest.readOnlyMessage}
                    </p>
                  )}
                </button>
              )
            })}
          </CardContent>
        </Card>

        {/* Right Panel: Unified Stream Feed + Targeted Reply Composer */}
        <Card className="flex flex-col border-border bg-card">
          <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquare className="h-4 w-4 text-primary" />
                Live Chat Feed
              </CardTitle>
              <CardDescription className="text-xs">
                Deduplicated, sanitized messages from YouTube and Twitch in real time.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border bg-background/60 p-0.5">
                {(["all", "youtube", "twitch"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setPlatformFilter(tab)}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-mono text-[11px] capitalize transition-colors",
                      platformFilter === tab
                        ? "bg-secondary text-foreground font-medium"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab === "all"
                      ? `All (${countsByPlatform.all})`
                      : tab === "youtube"
                        ? `YouTube (${countsByPlatform.youtube})`
                        : `Twitch (${countsByPlatform.twitch})`}
                  </button>
                ))}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 bg-transparent text-xs"
                onClick={() => setAutoPoll((prev) => !prev)}
              >
                {autoPoll ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {autoPoll ? "Live" : "Paused"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 bg-transparent"
                onClick={() => void fetchFeed(true)}
                disabled={refreshing}
                aria-label="Refresh chat feed"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
              </Button>
            </div>
          </CardHeader>

          {/* Error / Rate-limit / Expired Auth Alerts */}
          {(fetchError || platformErrors.length > 0) && (
            <div className="space-y-2 border-b border-border bg-destructive/5 px-4 py-3">
              {fetchError && (
                <div className="flex items-center gap-2 text-xs text-destructive">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{fetchError}</span>
                </div>
              )}
              {platformErrors.map((err) => (
                <div
                  key={`${err.destinationId}-${err.code}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 text-amber-400">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      <strong className="uppercase">{err.platform}:</strong> {err.message}
                      {err.retryAfterMs
                        ? ` (retrying in ${Math.ceil(err.retryAfterMs / 1000)}s)`
                        : ""}
                    </span>
                  </div>
                  {err.code === "auth_expired" && (
                    <Button asChild size="sm" variant="outline" className="h-6 text-[11px]">
                      <Link href="/profile">Reconnect</Link>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Message List */}
          <CardContent className="flex-1 p-0">
            <div className="h-[420px] overflow-y-auto px-4 py-3 space-y-2.5">
              {loading && (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Connecting to unified chat feed…
                </div>
              )}

              {!loading && filteredMessages.length === 0 && (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground">
                    <MessageSquare className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    {destinations.length === 0
                      ? "Connect a platform to view live chat"
                      : "Waiting for live chat messages"}
                  </p>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    {destinations.length === 0
                      ? "Once you add a YouTube or Twitch destination and authorize OAuth, incoming viewer messages will appear here."
                      : "Messages from your active YouTube and Twitch broadcasts will stream in automatically as viewers chat."}
                  </p>
                </div>
              )}

              {filteredMessages.map((msg) => {
                const style = PLATFORM_STYLES[msg.source]
                return (
                  <div
                    key={msg.id}
                    className="group flex items-start gap-2.5 rounded-lg border border-border/60 bg-background/50 px-3 py-2 text-sm transition-colors hover:border-border"
                  >
                    <Badge
                      variant="outline"
                      className={cn(
                        "mt-0.5 shrink-0 font-mono text-[10px] uppercase tracking-wider",
                        style.badgeClass,
                      )}
                    >
                      {msg.source === "youtube" ? "YT" : "TW"}
                    </Badge>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-xs font-semibold text-foreground">
                          {msg.author.displayName}
                        </span>
                        {msg.author.isOwner && (
                          <Badge
                            variant="outline"
                            className="border-primary/40 bg-primary/10 px-1.5 py-0 font-mono text-[9px] uppercase text-primary"
                          >
                            Host
                          </Badge>
                        )}
                        {msg.author.isModerator && !msg.author.isOwner && (
                          <Badge
                            variant="outline"
                            className="border-sky-500/40 bg-sky-500/10 px-1.5 py-0 font-mono text-[9px] uppercase text-sky-400"
                          >
                            Mod
                          </Badge>
                        )}
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                          <Clock className="h-2.5 w-2.5" />
                          {formatMessageTime(msg.timestamp)}
                        </span>
                      </div>
                      <p className="break-words text-xs leading-relaxed text-foreground/90">
                        {msg.message}
                      </p>
                    </div>
                  </div>
                )
              })}
              <div ref={feedEndRef} />
            </div>
          </CardContent>

          {/* Reply Composer */}
          <div className="border-t border-border bg-background/40 p-4 space-y-3">
            {selectedDestination && !selectedDestination.canReply && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300"
              >
                <div className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    <strong>Read-Only Mode:</strong>{" "}
                    {selectedDestination.readOnlyMessage ??
                      "Sending replies is unavailable for this destination."}
                  </span>
                </div>
                <Button asChild size="sm" variant="outline" className="h-6 border-amber-500/40 bg-transparent text-[11px] text-amber-200 hover:bg-amber-500/20">
                  <Link href="/profile">Manage OAuth</Link>
                </Button>
              </div>
            )}

            <form onSubmit={handleSendReply} className="space-y-2.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="w-full sm:w-56 shrink-0">
                  <Select
                    value={selectedDestinationId}
                    onValueChange={setSelectedDestinationId}
                    disabled={destinations.length === 0}
                  >
                    <SelectTrigger
                      aria-label="Reply destination"
                      className="h-9 bg-background text-xs"
                    >
                      <SelectValue placeholder="Select reply channel" />
                    </SelectTrigger>
                    <SelectContent>
                      {destinations.map((dest) => (
                        <SelectItem key={dest.destinationId} value={dest.destinationId}>
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                "h-2 w-2 rounded-full",
                                PLATFORM_STYLES[dest.platform].dotClass,
                              )}
                            />
                            <span className="truncate">{dest.label}</span>
                            {!dest.canReply && (
                              <span className="font-mono text-[10px] text-amber-400">
                                (Read-Only)
                              </span>
                            )}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-1 items-center gap-2">
                  <Input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    maxLength={MAX_REPLY_MESSAGE_LENGTH}
                    disabled={composerDisabled}
                    placeholder={
                      !selectedDestination
                        ? "Add a YouTube or Twitch destination to reply"
                        : !selectedDestination.canReply
                          ? "Replies locked — destination is in read-only mode"
                          : isRateLimited
                            ? "Rate limited — please wait before sending another reply"
                            : `Reply strictly to ${selectedDestination.label}…`
                    }
                    className="h-9 bg-background text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    className="h-9 shrink-0 gap-1.5 px-4"
                    disabled={composerDisabled || !replyText.trim()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sending ? "Sending…" : "Send"}
                  </Button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  {selectedDestination
                    ? `Target: ${selectedDestination.label} (${PLATFORM_STYLES[selectedDestination.platform].shortLabel} only)`
                    : "No reply destination selected"}
                </span>
                <span className="font-mono">
                  {replyText.length} / {MAX_REPLY_MESSAGE_LENGTH}
                </span>
              </div>
            </form>
          </div>
        </Card>
      </div>
    </div>
  )
}
