"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, Copy, Eye, EyeOff, Loader2, Play, Square, Radio } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface IngestInfo {
  ingestServerUrl: string
  ingestKey: string
  youtubeConnected: boolean
  relayStatus: { status: "listening" | "live" | "stopped"; uptime: number; destinations: number }
}

const PILL = {
  stopped: { label: "Offline", cls: "bg-zinc-800 text-zinc-300 border-zinc-700", dot: "bg-zinc-500" },
  listening: { label: "Waiting for OBS", cls: "bg-amber-500/10 text-amber-300 border-amber-500/30", dot: "bg-amber-400 animate-pulse" },
  live: { label: "Relaying Live", cls: "bg-red-500/10 text-red-300 border-red-500/30", dot: "bg-red-500 animate-pulse" },
} as const

const STEPS = [
  "Open OBS Studio → Settings → Stream and set Service to Custom.",
  "Paste the PermaRelay Server URL and Stream Key from above.",
  "Click Start Relay Listener here, then Start Streaming in OBS.",
]

function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="space-y-2">
      <label className="text-sm font-medium text-zinc-300">{label}</label>
      <div className="flex gap-2">
        <Input readOnly value={shown ? value : "•".repeat(24)} className="font-mono bg-zinc-950 border-zinc-800 text-zinc-100" />
        {secret && (
          <Button type="button" variant="outline" size="icon" aria-label={shown ? "Hide key" : "Reveal key"} onClick={() => setShown(s => !s)}>
            {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
        )}
        <Button type="button" variant="outline" size="icon" aria-label={`Copy ${label}`} onClick={copy} disabled={!value}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  )
}

export default function ObsRelayPage() {
  const { toast } = useToast()
  const [info, setInfo] = useState<IngestInfo | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ingest", { cache: "no-store" })
      if (res.ok) setInfo(await res.json())
    } catch {}
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [load])

  const act = async (action: "start" | "stop") => {
    setBusy(true)
    try {
      const res = await fetch("/api/ingest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Relay error", description: data.error || "Request failed", variant: "destructive" })
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  const status = info?.relayStatus.status ?? "stopped"
  const pill = PILL[status]

  return (
    <AuthGuard>
      <AppShell title="OBS Live Relay">
        <div className="mx-auto max-w-3xl space-y-6 p-4 text-zinc-100">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2"><Radio className="h-5 w-5 text-red-500" /> OBS Live Relay</CardTitle>
                <CardDescription>Stream from OBS to PermaRelay and we relay it to your connected channels.</CardDescription>
              </div>
              <span className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium", pill.cls)}>
                <span className={cn("h-2 w-2 rounded-full", pill.dot)} />{pill.label}
              </span>
            </CardHeader>
            <CardContent className="space-y-5">
              <CopyField label="PermaRelay RTMP Server URL" value={info?.ingestServerUrl ?? ""} />
              <CopyField label="OBS Stream Key" value={info?.ingestKey ?? ""} secret />
              {info && !info.youtubeConnected && (
                <p className="text-sm text-amber-300">Connect your YouTube channel before starting the relay.</p>
              )}
              <div className="flex gap-3">
                <Button onClick={() => act("start")} disabled={busy || status !== "stopped" || !info?.youtubeConnected}>
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}Start Relay Listener
                </Button>
                <Button variant="destructive" onClick={() => act("stop")} disabled={busy || status === "stopped"}>
                  <Square className="mr-2 h-4 w-4" />Stop Relay
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader><CardTitle>OBS Studio setup</CardTitle></CardHeader>
            <CardContent>
              <ol className="space-y-3">
                {STEPS.map((s, i) => (
                  <li key={i} className="flex gap-3 text-sm text-zinc-300">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500/20 text-xs font-semibold text-red-300">{i + 1}</span>
                    {s}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </AppShell>
    </AuthGuard>
  )
}
