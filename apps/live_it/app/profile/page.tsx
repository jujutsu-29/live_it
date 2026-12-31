"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  Save,
  ShieldCheck,
  X,
  Youtube,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { getOwnStreamSettings, updateProfile } from "@/lib/actions/user"

export default function ProfilePage() {
  const { data: session } = useSession()
  const { toast } = useToast()

  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isLoadingKey, setIsLoadingKey] = useState(true)
  const [profile, setProfile] = useState({
    name: "",
    email: "",
    avatar: "",
    streamKey: "",
    youtubeUserName: "",
  })
  const [savedSnapshot, setSavedSnapshot] = useState({
    hasKey: false,
    youtubeUserName: "",
  })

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

    async function loadStreamKey(id: string) {
      try {
        const res = await getOwnStreamSettings()
        const handle = res?.youtubeUserName || ""
        if (!cancelled) {
          setProfile((prev) => ({
            ...prev,
            streamKey: "",
            youtubeUserName: handle,
          }))
          setSavedSnapshot({ hasKey: res.hasKey, youtubeUserName: handle })
          if (!res.hasKey) setIsEditing(true)
        }
      } catch {
        if (!cancelled) {
          toast({
            title: "Unable to load stream key",
            description: "Please refresh and try again.",
            variant: "destructive",
          })
        }
      } finally {
        if (!cancelled) setIsLoadingKey(false)
      }
    }

    void loadStreamKey(userId)
    return () => {
      cancelled = true
    }
  }, [session, toast])

  const handleSave = async () => {
    if (!session?.user?.id) return
    setIsSaving(true)
    try {
      await updateProfile(
        {
          streamKey: profile.streamKey.trim() || null,
          youtubeUserName: profile.youtubeUserName.trim() || null,
        },
        session.user.id,
      )
      setSavedSnapshot({
        hasKey: Boolean(profile.streamKey.trim()) || savedSnapshot.hasKey,
        youtubeUserName: profile.youtubeUserName.trim(),
      })
      setProfile(prev=>({...prev, streamKey:""}))
      setIsEditing(false)
      toast({
        title: "Destination saved",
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

  const handleCancel = () => {
    setProfile((prev) => ({
      ...prev,
      streamKey: "",
      youtubeUserName: savedSnapshot.youtubeUserName,
    }))
    setIsEditing(false)
  }

  const isKeyConfigured = savedSnapshot.hasKey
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
        description="Manage your creator identity and encrypted YouTube RTMP stream key."
        headerActions={
          isEditing ? (
            <div className="flex items-center gap-2">
              {isKeyConfigured && <Button variant="outline" size="sm" onClick={handleCancel} disabled={isSaving} className="h-8 bg-transparent">
                <X className="mr-1.5 h-3.5 w-3.5" />
                Cancel
              </Button>}
              <Button size="sm" onClick={() => void handleSave()} disabled={isSaving} className="h-8">
                <Save className="mr-1.5 h-3.5 w-3.5" />
                {isSaving ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setIsEditing(true)} className="h-8 bg-transparent">
              <Edit3 className="mr-1.5 h-3.5 w-3.5" />
              Edit Settings
            </Button>
          )
        }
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
                  {isKeyConfigured ? (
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
                    Your RTMP stream key is encrypted before storage and decrypted only when launching a broadcast worker.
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
                      Default RTMP ingest credentials used when launching streams from your library.
                    </CardDescription>
                  </div>
                  <span className="hidden sm:inline-flex rounded border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    rtmps://a.rtmps.youtube.com:443/live2
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="streamKey" className="text-xs font-medium">
                    Stream Key
                  </Label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="streamKey"
                        type="password"
                        autoComplete="new-password"
                        value={isLoadingKey ? "" : profile.streamKey}
                        onChange={(e) => setProfile({ ...profile, streamKey: e.target.value })}
                        disabled={!isEditing || isLoadingKey}
                        placeholder={
                          isLoadingKey
                            ? "Loading stream key…"
                            : isKeyConfigured ? "Saved securely. Enter a new key to replace." : "Paste your YouTube Studio stream key"
                        }
                        className="bg-background pr-10 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Find this in <span className="text-foreground">YouTube Studio → Go Live → Stream Settings → Stream key</span>.
                    Never share your stream key publicly.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="youtubeUserName" className="text-xs font-medium">
                    YouTube Channel Handle
                  </Label>
                  <Input
                    id="youtubeUserName"
                    value={profile.youtubeUserName}
                    onChange={(e) => setProfile({ ...profile, youtubeUserName: e.target.value })}
                    disabled={!isEditing}
                    placeholder="https://youtube.com/@yourchannel"
                    className="bg-background"
                  />
                </div>
              </CardContent>
              {isEditing && (
                <CardFooter className="flex items-center justify-end gap-2 border-t border-border pt-4">
                  {isKeyConfigured && <Button type="button" variant="outline" onClick={handleCancel} disabled={isSaving} className="bg-transparent">Cancel</Button>}
                  <Button type="button" size="sm" onClick={() => void handleSave()} disabled={isSaving || isLoadingKey}>
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                    {isSaving ? "Saving…" : "Save Stream Key"}
                  </Button>
                </CardFooter>
              )}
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
