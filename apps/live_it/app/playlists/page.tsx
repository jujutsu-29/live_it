"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { ArrowDown, ArrowUp, Clock, ListMusic, Plus, Radio, Repeat, Square, Trash2, X } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface LibraryVideo { id: string; title: string; duration: number | null }
interface PlaylistItem { id: string; position: number; video: LibraryVideo }
interface Playlist {
  id: string
  name: string
  loopMode: "loop" | "once"
  status: "idle" | "live" | "failed"
  items: PlaylistItem[]
}

function fmt(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`
}
const total = (videos: (LibraryVideo | undefined)[]) => videos.reduce((a, v) => a + (v?.duration ?? 0), 0)

export default function PlaylistsPage() {
  const { toast } = useToast()
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [library, setLibrary] = useState<LibraryVideo[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [loopMode, setLoopMode] = useState<"loop" | "once">("loop")
  const [draft, setDraft] = useState<string[]>([])

  const load = useCallback(async () => {
    try {
      const [p, v] = await Promise.all([fetch("/api/playlists"), fetch("/api/videos")])
      if (p.ok) setPlaylists((await p.json()).playlists ?? [])
      if (v.ok) setLibrary(await v.json())
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const byId = useMemo(() => new Map(library.map(v => [v.id, v])), [library])

  async function call(key: string, url: string, init: RequestInit, ok?: string) {
    setBusy(key)
    try {
      const res = await fetch(url, { ...init, headers: { "content-type": "application/json" } })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Request failed")
      if (ok) toast({ title: ok })
      await load()
      return true
    } catch (e) {
      toast({ title: "Something went wrong", description: e instanceof Error ? e.message : undefined, variant: "destructive" })
      return false
    } finally { setBusy(null) }
  }

  const move = <T,>(arr: T[], i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= arr.length) return arr
    const next = [...arr];
    [next[i], next[j]] = [next[j], next[i]]
    return next
  }

  async function create() {
    if (!name.trim() || !draft.length) return
    const done = await call("create", "/api/playlists", { method: "POST", body: JSON.stringify({ name, loopMode, videoIds: draft }) }, "Playlist created")
    if (done) { setName(""); setDraft([]) }
  }

  const reorder = (p: Playlist, i: number, d: -1 | 1) =>
    call(p.id, `/api/playlists/${p.id}`, { method: "PATCH", body: JSON.stringify({ videoIds: move(p.items.map(x => x.video.id), i, d) }) })

  return (
    <AuthGuard>
      <AppShell title="24/7 Playlists" description="Chain videos into a seamless, never-ending cloud loop to YouTube, Twitch, Kick & more.">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
          <Card className="border-border bg-card h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><Plus className="h-4 w-4 text-primary" />New playlist</CardTitle>
              <CardDescription className="text-xs">Pick videos in the order they should play.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="pl-name" className="text-xs">Name</Label>
                <Input id="pl-name" value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder="Lo-Fi all night" className="bg-background" />
              </div>
              <div className="flex gap-2">
                {(["loop", "once"] as const).map(m => (
                  <Button key={m} type="button" size="sm" variant={loopMode === m ? "default" : "outline"} onClick={() => setLoopMode(m)} className={cn("h-8 flex-1 gap-1.5", loopMode !== m && "bg-transparent")}>
                    <Repeat className="h-3.5 w-3.5" />{m === "loop" ? "Loop 24/7" : "Play once"}
                  </Button>
                ))}
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Library ({library.length})</Label>
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border bg-background/60 p-1.5">
                  {loading && <p className="p-2 text-xs text-muted-foreground">Loading…</p>}
                  {!loading && !library.length && <p className="p-2 text-xs text-muted-foreground">Upload videos in your library first.</p>}
                  {library.map(v => (
                    <button key={v.id} type="button" onClick={() => setDraft(d => [...d, v.id])} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-secondary">
                      <span className="truncate">{v.title}</span>
                      <span className="shrink-0 font-mono text-muted-foreground">{v.duration ? fmt(v.duration) : "—"}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Queue · {fmt(total(draft.map(id => byId.get(id))))}</Label>
                {draft.length === 0 && <p className="text-xs text-muted-foreground">No tracks selected.</p>}
                {draft.map((id, i) => (
                  <div key={`${id}-${i}`} className="flex items-center gap-1 rounded-md border border-border bg-background/60 px-2 py-1 text-xs">
                    <span className="w-5 font-mono text-muted-foreground">{i + 1}</span>
                    <span className="flex-1 truncate">{byId.get(id)?.title}</span>
                    <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Move up" onClick={() => setDraft(d => move(d, i, -1))}><ArrowUp className="h-3 w-3" /></Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Move down" onClick={() => setDraft(d => move(d, i, 1))}><ArrowDown className="h-3 w-3" /></Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Remove" onClick={() => setDraft(d => d.filter((_, k) => k !== i))}><X className="h-3 w-3" /></Button>
                  </div>
                ))}
              </div>
              <Button className="w-full" disabled={!name.trim() || !draft.length || busy === "create"} onClick={() => void create()}>
                {busy === "create" ? "Creating…" : "Create playlist"}
              </Button>
            </CardContent>
          </Card>

          <div className="space-y-4">
            {!loading && !playlists.length && (
              <Card className="border-dashed border-border bg-card/50">
                <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                  <ListMusic className="h-8 w-8 text-muted-foreground" />
                  <p className="text-sm font-medium">No playlists yet</p>
                  <p className="text-xs text-muted-foreground">Create one to run a seamless 24/7 channel.</p>
                </CardContent>
              </Card>
            )}
            {playlists.map(p => {
              const live = p.status === "live"
              return (
                <Card key={p.id} className={cn("border-border bg-card", live && "border-primary/50")}>
                  <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                    <div className="min-w-0 space-y-1">
                      <CardTitle className="flex items-center gap-2 truncate text-base">
                        {p.name}
                        <Badge variant={live ? "default" : "secondary"} className="text-[10px] uppercase">{live ? "Live" : p.status === "failed" ? "Failed" : "Idle"}</Badge>
                      </CardTitle>
                      <CardDescription className="flex items-center gap-3 text-xs">
                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{fmt(total(p.items.map(i => i.video)))} runtime</span>
                        <span className="flex items-center gap-1"><Repeat className="h-3 w-3" />{p.loopMode === "loop" ? "24/7 loop" : "Once"}</span>
                        <span>{p.items.length} tracks</span>
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {live ? (
                        <Button size="sm" variant="destructive" className="gap-1.5" disabled={busy === p.id} onClick={() => void call(p.id, `/api/playlists/${p.id}`, { method: "POST", body: JSON.stringify({ action: "stop" }) }, "Playlist stopped")}>
                          <Square className="h-3.5 w-3.5" />Stop Playlist
                        </Button>
                      ) : (
                        <Button size="sm" className="gap-1.5" disabled={busy === p.id} onClick={() => void call(p.id, `/api/playlists/${p.id}`, { method: "POST", body: JSON.stringify({ action: "start" }) }, "Going live — downloading tracks")}>
                          <Radio className="h-3.5 w-3.5" />Go Live
                        </Button>
                      )}
                      <Button size="icon" variant="outline" className="h-8 w-8 bg-transparent" aria-label="Delete playlist" disabled={live || busy === p.id} onClick={() => void call(p.id, `/api/playlists/${p.id}`, { method: "DELETE" }, "Playlist deleted")}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-1">
                    {p.items.map((it, i) => (
                      <div key={it.id} className="flex items-center gap-2 rounded-md border border-border bg-background/60 px-2 py-1.5 text-xs">
                        <span className="w-5 font-mono text-muted-foreground">{i + 1}</span>
                        <span className="flex-1 truncate">{it.video.title}</span>
                        <span className="font-mono text-muted-foreground">{it.video.duration ? fmt(it.video.duration) : "—"}</span>
                        <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Move up" disabled={live || i === 0 || busy === p.id} onClick={() => void reorder(p, i, -1)}><ArrowUp className="h-3 w-3" /></Button>
                        <Button size="icon" variant="ghost" className="h-6 w-6" aria-label="Move down" disabled={live || i === p.items.length - 1 || busy === p.id} onClick={() => void reorder(p, i, 1)}><ArrowDown className="h-3 w-3" /></Button>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      </AppShell>
    </AuthGuard>
  )
}
