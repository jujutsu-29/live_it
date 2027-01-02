"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  Save,
  ShieldCheck,
  Unlink,
  X,
  Youtube,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { getOwnStreamSettings, updateProfile } from "@/lib/actions/user"

function ProfileContent() {
  const { data: session } = useSession()
  const searchParams = useSearchParams()
  const { toast } = useToast()

  const youtubeStatus = searchParams.get("youtube")
  const youtubeError = searchParams.get("youtube_error")

  const [bannerDismissed, setBannerDismissed] = useState(false)
  const [isEditingManual, setIsEditingManual] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDisconnecting, setIsDisconnecting] = useState(false)
  const [isLoadingKey, setIsLoadingKey] = useState(true)

  const [profile, setProfile] = useState({
    name: "",
    email: "",
    avatar: "",
    streamKey: "",
    youtubeUserName: "",
    youtubeConnected: false,
    youtubeChannelId: "",
  })
  const [hasSavedKey, setHasSavedKey] = useState(false)
  const [allowManualStreamKey, setAllowManualStreamKey] = useState(false)

  useEffect(() => {
    setBannerDismissed(false)
  }, [youtubeStatus, youtubeError])

  useEffect(() => {
    if (!session?.user) return

    setProfile((prev) => ({
      ...prev,
      name: session.user?.name || "",
      email: session.user?.email || "",
      avatar: session.user?.image || "",
    }))

    const userId = session.user.id
    if (!userId) {
      setIsLoadingKey(false)
      return
    }

    let cancelled = false
    setIsLoadingKey(true)

    async function loadStreamSettings() {
      try {
        const res = await getOwnStreamSettings()
        const handle = res?.youtubeUserName || ""
        const connected = Boolean(res?.youtubeConnected)
        const channelId = res?.youtubeChannelId || ""
        const hasKey = Boolean(res?.hasKey)
        const allowManual = Boolean(res?.allowManualStreamKey)

        if (!cancelled) {
          setProfile((prev) => ({
            ...prev,
            streamKey: "",
            youtubeUserName: handle,
            youtubeConnected: connected,
            youtubeChannelId: channelId,
          }))
          setHasSavedKey(hasKey)
          setAllowManualStreamKey(allowManual)

          if (!connected && !hasKey && allowManual) {
            setManualOpen(true)
            setIsEditingManual(true)
          } else {
            setManualOpen(false)
            setIsEditingManual(false)
          }
        }
      } catch {
        if (!cancelled) {
          toast({
            title: "Unable to load destination settings",
            description: "Please refresh and try again.",
            variant: "destructive",
          })
        }
      } finally {
        if (!cancelled) setIsLoadingKey(false)
      }
    }

    void loadStreamSettings()
    return () => {
      cancelled = true
    }
  }, [session, toast])

  const handleSaveManualKey = async () => {
    if (!session?.user?.id) return
    const trimmedKey = profile.streamKey.trim()
    if (!trimmedKey) {
      toast({
        title: "Enter a stream key",
        description: "Paste your YouTube Studio stream key before saving.",
        variant: "destructive",
      })
      return
    }

    setIsSaving(true)
    try {
      await updateProfile(
        {
          streamKey: trimmedKey,
        },
        session.user.id,
      )
      setProfile((prev) => ({ ...prev, streamKey: "" }))
      setHasSavedKey(true)
      setIsEditingManual(false)
      toast({
        title: "Stream key saved",
        description: "Your encrypted YouTube stream key has been updated.",
      })
    } catch {
      toast({
        title: "Save failed",
        description: "Could not save your stream key. Please try again.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancelManual = () => {
    setProfile((prev) => ({
      ...prev,
      streamKey: "",
    }))
    setIsEditingManual(false)
  }

  const handleDisconnectYouTube = async () => {
    setIsDisconnecting(true)
    try {
      const response = await fetch("/api/oauth/youtube/disconnect", {
        method: "POST",
      })
      if (!response.ok) {
        throw new Error("Disconnect failed")
      }
      setProfile((prev) => ({
        ...prev,
        youtubeConnected: false,
        youtubeUserName: "",
        youtubeChannelId: "",
      }))
      if (!hasSavedKey) {
        setManualOpen(true)
        setIsEditingManual(true)
      }
      toast({
        title: "YouTube disconnected",
        description: "Your YouTube OAuth connection has been removed.",
      })
    } catch {
      toast({
        title: "Disconnect failed",
        description: "Could not disconnect your YouTube channel. Please try again.",
        variant: "destructive",
      })
    } finally {
      setIsDisconnecting(false)
    }
  }

  const isKeyConfigured = hasSavedKey
  const displayHandle = profile.youtubeUserName || profile.youtubeChannelId || "Connected Channel"
  const initials =
    profile.name
      ?.split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "LI"

  return (
    <AuthGuard>
      <AppShell
        title="Destinations & Profile"
        description="Connect your YouTube channel or manage your encrypted RTMP stream key."
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Creator Overview Card */}
          <Card className="lg:col-span-1 border-border bg-card h-fit">
            <CardContent className="pt-6">
              <div className="flex flex-col items-center text-center space-y-4">
                <Avatar className="h-20 w-20 border border-border">
                  <AvatarImage src={profile.avatar || undefined} alt={profile.name || "Creator"} />
                  <AvatarFallback className="bg-secondary text-lg font-semibold">
                    {initials}
                  </AvatarFallback>
                </Avatar>

                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-foreground">
                    {profile.name || "Creator"}
                  </h2>
                  <p className="text-xs text-muted-foreground">{profile.email}</p>
                </div>

                <Badge
                  variant="outline"
                  className={
                    isKeyConfigured
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 gap-1.5"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-400 gap-1.5"
                  }
                >
                  {profile.youtubeConnected && isKeyConfigured ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      YouTube Connected
                    </>
                  ) : isKeyConfigured ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      YouTube RTMP Ready
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-3 w-3" />
                      Stream Key Needed
                    </>
                  )}
                </Badge>

                <div className="w-full rounded-lg border border-border bg-background/60 p-3 text-left text-xs text-muted-foreground space-y-1.5">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    Encrypted at rest
                  </div>
                  <p className="leading-relaxed">
                    Your OAuth tokens and RTMP stream key are encrypted before storage and decrypted only when launching a live broadcast.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Details & RTMP Configuration */}
          <div className="lg:col-span-2 space-y-6">
            {/* YouTube RTMP Destination Card */}
            <Card className="border-border bg-card">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Youtube className="h-4 w-4 text-primary" />
                      YouTube Live Destination
                    </CardTitle>
                    <CardDescription className="mt-1">
                      Connect your YouTube channel to auto-sync your verified RTMP stream key.
                    </CardDescription>
                  </div>
                  <span className="hidden sm:inline-flex rounded border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    rtmps://a.rtmps.youtube.com:443/live2
                  </span>
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* OAuth Feedback Banners */}
                {!bannerDismissed && youtubeStatus === "connected" && (
                  <div
                    role="status"
                    className="flex items-start justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200"
                  >
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <div className="space-y-0.5">
                        <p className="font-medium text-emerald-300">
                          YouTube channel connected &amp; stream key synced
                        </p>
                        <p className="text-emerald-200/80 leading-relaxed">
                          Your reusable RTMP stream key was fetched directly from YouTube Studio, encrypted, and saved. You&apos;re ready to go live.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBannerDismissed(true)}
                      className="text-emerald-300/70 hover:text-emerald-200"
                      aria-label="Dismiss notification"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {!bannerDismissed && youtubeError === "live_not_enabled" && (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-100 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <div className="space-y-1">
                          <p className="font-medium text-amber-300">
                            Live streaming is not enabled on this YouTube channel yet
                          </p>
                          <p className="text-amber-100/80 leading-relaxed">
                            YouTube requires one-time live streaming activation (which takes up to <strong>24 hours</strong>) before a stream key can be generated.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBannerDismissed(true)}
                        className="text-amber-300/70 hover:text-amber-200"
                        aria-label="Dismiss alert"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-amber-100/85 pl-1">
                      <li>Open YouTube Studio and click <strong>Create → Go Live</strong>.</li>
                      <li>Complete phone verification if prompted and request live streaming access.</li>
                      <li>Wait up to 24 hours for YouTube to activate your channel.</li>
                      <li>Return here and click <strong>Connect YouTube Channel</strong> again to auto-sync your key.</li>
                    </ol>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button asChild size="sm" variant="outline" className="h-7 border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100">
                        <a
                          href="https://studio.youtube.com/channel/UC/livestreaming"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open YouTube Studio
                          <ExternalLink className="ml-1.5 h-3 w-3" />
                        </a>
                      </Button>
                    </div>
                  </div>
                )}

                {!bannerDismissed && youtubeError && youtubeError !== "live_not_enabled" && (
                  <div
                    role="alert"
                    className="flex items-start justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive-foreground"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                      <div className="space-y-0.5">
                        <p className="font-medium text-red-300">
                          {youtubeError === "channel_already_linked"
                            ? "YouTube channel already linked to another account"
                            : youtubeError === "no_channel"
                              ? "No YouTube channel found"
                              : youtubeError === "access_denied"
                                ? "YouTube connection cancelled"
                                : "Unable to connect YouTube channel"}
                        </p>
                        <p className="text-muted-foreground leading-relaxed">
                          {youtubeError === "channel_already_linked"
                            ? "This YouTube channel is already connected to another PermaRelay workspace. Disconnect it from that account first before linking it here."
                            : youtubeError === "no_channel"
                              ? "The Google account you selected does not have an active YouTube channel. Create a channel on YouTube or connect with a different Google account."
                              : youtubeError === "access_denied"
                                ? "You cancelled the Google permission prompt. You can connect your channel anytime above."
                                : "Something went wrong while verifying your YouTube channel or fetching your stream key. Please try again."}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBannerDismissed(true)}
                      className="text-muted-foreground hover:text-foreground"
                      aria-label="Dismiss error"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {/* Connect YouTube Channel Section */}
                {isLoadingKey ? (
                  <div className="rounded-lg border border-border bg-background/60 p-4 text-xs text-muted-foreground">
                    Checking YouTube channel connection…
                  </div>
                ) : profile.youtubeConnected ? (
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                          <Youtube className="h-4 w-4" />
                        </div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">
                              {displayHandle}
                            </span>
                            <Badge
                              variant="outline"
                              className="border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-[10px] px-1.5 py-0"
                            >
                              <CheckCircle2 className="mr-1 h-2.5 w-2.5" />
                              Connected
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {isKeyConfigured
                              ? "Verified YouTube channel with an encrypted RTMP stream key ready."
                              : "Channel linked. Click Reconnect / Sync Key to fetch a stream key."}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button asChild size="sm" variant="outline" className="h-8 bg-transparent">
                          <a href="/api/oauth/youtube/connect">
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                            Reconnect / Sync Key
                          </a>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleDisconnectYouTube()}
                          disabled={isDisconnecting}
                          className="h-8 bg-transparent text-muted-foreground hover:text-destructive hover:border-destructive/40"
                        >
                          <Unlink className="mr-1.5 h-3.5 w-3.5" />
                          {isDisconnecting ? "Disconnecting…" : "Disconnect"}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-border bg-background/60 p-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                          <Link2 className="h-4 w-4" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-foreground">
                            Connect YouTube Channel
                          </p>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            Grant YouTube Live permission to verify your channel and automatically fetch your reusable RTMP stream key—no copy-pasting required.
                          </p>
                        </div>
                      </div>

                      <Button asChild size="sm" className="shrink-0 h-9">
                        <a href="/api/oauth/youtube/connect">
                          <Youtube className="mr-1.5 h-4 w-4" />
                          Connect YouTube Channel
                        </a>
                      </Button>
                    </div>
                  </div>
                )}

                {/* Collapsible Manual Stream Key (Advanced) */}
                {!isLoadingKey && profile.youtubeConnected ? (
                  <p className="text-xs text-muted-foreground">
                    {allowManualStreamKey
                      ? "Disconnect above if you ever need to enter a manual RTMP key."
                      : "Your YouTube channel is synced via OAuth and ready for live streaming."}
                  </p>
                ) : !isLoadingKey && !allowManualStreamKey ? (
                  <div className="rounded-lg border border-border bg-background/40 px-4 py-3 text-xs text-muted-foreground">
                    On the Free plan, connect your YouTube channel with 1-click OAuth above so
                    your channel syncs securely. Manual RTMP stream keys are available on{" "}
                    <Link
                      href="/billing"
                      className="text-foreground underline underline-offset-4 hover:text-primary"
                    >
                      Creator and Pro Studio plans
                    </Link>
                    .
                  </div>
                ) : !isLoadingKey ? (
                  <div className="rounded-lg border border-border bg-background/40">
                  <button
                    type="button"
                    onClick={() => setManualOpen((prev) => !prev)}
                    aria-expanded={manualOpen}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      {manualOpen ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      Manual Stream Key (Advanced)
                    </span>
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {isKeyConfigured ? "Key configured" : "Not set"}
                    </span>
                  </button>

                  {manualOpen && (
                    <div className="border-t border-border px-4 py-4 space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label htmlFor="streamKey" className="text-xs font-medium">
                            Stream Key
                          </Label>
                          {!isEditingManual && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setIsEditingManual(true)}
                              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                            >
                              <Edit3 className="mr-1 h-3 w-3" />
                              {isKeyConfigured ? "Replace Key" : "Edit Key"}
                            </Button>
                          )}
                        </div>

                        <div className="relative flex-1">
                          <Input
                            id="streamKey"
                            type="password"
                            autoComplete="new-password"
                            value={isLoadingKey ? "" : profile.streamKey}
                            onChange={(e) => setProfile({ ...profile, streamKey: e.target.value })}
                            disabled={!isEditingManual || isLoadingKey}
                            placeholder={
                              isLoadingKey
                                ? "Loading stream key…"
                                : isKeyConfigured
                                  ? "Saved securely. Enter a new key to replace."
                                  : "Paste your YouTube Studio stream key (e.g. abcd-efgh-ijkl-mnop)"
                            }
                            className="bg-background font-mono text-xs"
                          />
                        </div>

                        <p className="text-[11px] text-muted-foreground">
                          Find this in <span className="text-foreground">YouTube Studio → Go Live → Stream Settings → Stream key</span>.
                          Never share your stream key publicly.
                        </p>
                      </div>

                      {isEditingManual && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          {isKeyConfigured && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleCancelManual}
                              disabled={isSaving}
                              className="h-8 bg-transparent"
                            >
                              <X className="mr-1.5 h-3.5 w-3.5" />
                              Cancel
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void handleSaveManualKey()}
                            disabled={isSaving || isLoadingKey || profile.streamKey.trim().length === 0}
                            className="h-8"
                          >
                            <Save className="mr-1.5 h-3.5 w-3.5" />
                            {isSaving ? "Saving…" : "Save Stream Key"}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {/* Account Info */}
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-base">Account Identity</CardTitle>
                <CardDescription>Synced automatically from your Google account.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="name" className="text-xs font-medium">
                    Full Name
                  </Label>
                  <Input id="name" value={profile.name} disabled className="bg-background/60" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email" className="text-xs font-medium">
                    Email Address
                  </Label>
                  <Input id="email" type="email" value={profile.email} disabled className="bg-background/60" />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  )
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <AuthGuard>
          <AppShell
            title="Destinations & Profile"
            description="Connect your YouTube channel or manage your encrypted RTMP stream key."
          >
            <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
              Loading profile settings…
            </div>
          </AppShell>
        </AuthGuard>
      }
    >
      <ProfileContent />
    </Suspense>
  )
}
