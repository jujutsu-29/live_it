"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Clock,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquareText,
  Music2,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Type,
  Upload,
} from "lucide-react"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useToast } from "@/hooks/use-toast"
import {
  createDefaultOverlayConfig,
  OVERLAY_CORNERS,
  OVERLAY_FONT_OPTIONS,
  type CountdownPosition,
  type LowerThirdPosition,
  type OverlayConfig,
  type OverlayCorner,
  type OverlayFontFamily,
  type OverlayPreset,
  type TickerPosition,
  type TickerSpeed,
} from "@/lib/overlays/types"
import { cn } from "@/lib/utils"

const ACCENT_SWATCHES = [
  { name: "Broadcast Rose", hex: "#e11d48" },
  { name: "Electric Violet", hex: "#8b5cf6" },
  { name: "Studio Cyan", hex: "#06b6d4" },
  { name: "Emerald Live", hex: "#10b981" },
  { name: "Amber Gold", hex: "#f59e0b" },
  { name: "Cobalt Blue", hex: "#3b82f6" },
]

const CORNER_LABELS: Record<OverlayCorner, string> = {
  "top-left": "Top Left",
  "top-right": "Top Right",
  "bottom-left": "Bottom Left",
  "bottom-right": "Bottom Right",
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(clamped / 60)
  const secs = clamped % 60
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

export function OverlayStudio() {
  const { toast } = useToast()
  const [presets, setPresets] = useState<OverlayPreset[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null)
  const [presetName, setPresetName] = useState("Main Channel Brand Kit")
  const [isDefault, setIsDefault] = useState(true)
  const [config, setConfig] = useState<OverlayConfig>(() => createDefaultOverlayConfig())
  const [showSafeGrid, setShowSafeGrid] = useState(false)
  const [logoError, setLogoError] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const logoInputRef = useRef<HTMLInputElement | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OverlayPreset | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function handleLogoFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    if (!["image/png", "image/webp", "image/jpeg"].includes(file.type)) {
      toast({
        title: "Unsupported image format",
        description: "Please upload a PNG, WebP, or JPEG logo.",
        variant: "destructive",
      })
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      toast({
        title: "Logo too large",
        description: "Please choose a logo image under 2 MB.",
        variant: "destructive",
      })
      return
    }

    setUploadingLogo(true)
    try {
      const signRes = await fetch("/api/overlays/logo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          contentType: file.type,
          fileSize: file.size,
        }),
      })
      const signData = await signRes.json().catch(() => ({}))
      if (!signRes.ok || !signData.uploadUrl || !signData.previewUrl) {
        throw new Error(signData.error ?? "Could not prepare logo upload.")
      }

      const putRes = await fetch(signData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      })
      if (!putRes.ok) {
        throw new Error("Logo upload failed. Please try again.")
      }

      setLogoError(false)
      setConfig((prev) => ({
        ...prev,
        enabled: true,
        watermark: {
          ...prev.watermark,
          enabled: true,
          url: signData.previewUrl as string,
        },
      }))
      toast({
        title: "Logo uploaded",
        description: "Click Save Preset to keep this logo on your Brand Kit.",
      })
    } catch (err) {
      toast({
        title: "Upload failed",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setUploadingLogo(false)
    }
  }

  // Live preview ticking countdown & ticker offset
  const [remainingSeconds, setRemainingSeconds] = useState(config.countdown.durationSeconds)

  useEffect(() => {
    setRemainingSeconds(config.countdown.durationSeconds)
  }, [config.countdown.durationSeconds])

  useEffect(() => {
    if (!config.enabled || !config.countdown.enabled) return
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : config.countdown.durationSeconds))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [config.enabled, config.countdown.enabled, config.countdown.durationSeconds])

  const loadPresets = useCallback(async () => {
    try {
      const res = await fetch("/api/overlays")
      if (!res.ok) {
        setLoading(false)
        return
      }
      const data = await res.json()
      const list: OverlayPreset[] = Array.isArray(data.presets) ? data.presets : []
      setPresets(list)
      if (list.length > 0) {
        const initial = list.find((p) => p.isDefault) ?? list[0]!
        setSelectedPresetId(initial.id)
        setPresetName(initial.name)
        setIsDefault(initial.isDefault)
        setConfig(initial.config)
      }
    } catch {
      // Allow offline/local preview even if API is unavailable
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadPresets()
  }, [loadPresets])

  const activeFontCss = useMemo(() => {
    return (
      OVERLAY_FONT_OPTIONS.find((f) => f.value === config.brand.fontFamily)?.cssFamily ??
      OVERLAY_FONT_OPTIONS[0]!.cssFamily
    )
  }, [config.brand.fontFamily])

  const activeLayerCount = useMemo(() => {
    if (!config.enabled) return 0
    let count = 0
    if (config.watermark.enabled && config.watermark.url.trim()) count += 1
    if (config.lowerThird.enabled && (config.lowerThird.headline.trim() || config.lowerThird.subtitle.trim())) count += 1
    if (config.nowPlaying.enabled && config.nowPlaying.trackTitle.trim()) count += 1
    if (config.countdown.enabled) count += 1
    if (config.ticker.enabled && config.ticker.text.trim()) count += 1
    return count
  }, [config])

  function selectPreset(preset: OverlayPreset) {
    setSelectedPresetId(preset.id)
    setPresetName(preset.name)
    setIsDefault(preset.isDefault)
    setConfig(preset.config)
    setLogoError(false)
  }

  function startNewPreset() {
    setSelectedPresetId(null)
    setPresetName("New Broadcast Preset")
    setIsDefault(presets.length === 0)
    setConfig(createDefaultOverlayConfig())
    setLogoError(false)
  }

  async function handleSavePreset() {
    const trimmedName = presetName.trim()
    if (!trimmedName) {
      toast({
        title: "Preset name required",
        description: "Give your Brand Kit a short name before saving.",
        variant: "destructive",
      })
      return
    }

    setSaving(true)
    try {
      const isUpdate = Boolean(selectedPresetId)
      const url = isUpdate ? `/api/overlays/${selectedPresetId}` : "/api/overlays"
      const method = isUpdate ? "PATCH" : "POST"

      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          isDefault,
          config,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error ?? "Could not save preset")
      }

      const saved: OverlayPreset = data.preset
      setSelectedPresetId(saved.id)
      setPresets((prev) => {
        const updatedList = prev.map((item) =>
          saved.isDefault && item.id !== saved.id ? { ...item, isDefault: false } : item,
        )
        const exists = updatedList.some((item) => item.id === saved.id)
        return exists
          ? updatedList.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...updatedList]
      })

      toast({
        title: isUpdate ? "Brand Kit updated" : "Brand Kit saved",
        description: `"${saved.name}" is ready to apply to your live broadcasts.`,
      })
    } catch (err) {
      toast({
        title: "Unable to save preset",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  async function handleDeletePreset() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/overlays/${deleteTarget.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Unable to delete preset")

      const remaining = presets.filter((item) => item.id !== deleteTarget.id)
      setPresets(remaining)
      if (selectedPresetId === deleteTarget.id) {
        if (remaining.length > 0) {
          selectPreset(remaining[0]!)
        } else {
          startNewPreset()
        }
      }
      toast({
        title: "Preset removed",
        description: `"${deleteTarget.name}" was deleted.`,
      })
      setDeleteTarget(null)
    } catch (err) {
      toast({
        title: "Could not delete preset",
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      })
    } finally {
      setDeleting(false)
    }
  }

  const tickerHasTop = config.enabled && config.ticker.enabled && config.ticker.text.trim() && config.ticker.position === "top"
  const tickerHasBottom = config.enabled && config.ticker.enabled && config.ticker.text.trim() && config.ticker.position === "bottom"

  const tickerDurationSeconds =
    config.ticker.speed === "fast" ? 10 : config.ticker.speed === "slow" ? 26 : 16

  function cornerPositionClass(position: OverlayCorner): string {
    const topCls = tickerHasTop ? "top-11" : "top-4"
    const bottomCls = tickerHasBottom ? "bottom-11" : "bottom-4"
    switch (position) {
      case "top-left":
        return `${topCls} left-4`
      case "top-right":
        return `${topCls} right-4`
      case "bottom-left":
        return `${bottomCls} left-4`
      case "bottom-right":
        return `${bottomCls} right-4`
    }
  }

  return (
    <div className="space-y-6">
      <style>{`
        @keyframes liveit-ticker-scroll {
          0% { transform: translateX(100%); }
          100% { transform: translateX(-100%); }
        }
      `}</style>

      {/* Top Preset Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="min-w-[220px] flex-1 sm:max-w-xs">
            <Label htmlFor="preset-name" className="sr-only">
              Preset Name
            </Label>
            <Input
              id="preset-name"
              value={presetName}
              maxLength={80}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Brand Kit name"
              className="bg-background font-medium"
            />
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-1.5">
            <Switch
              id="master-overlay-toggle"
              checked={config.enabled}
              onCheckedChange={(checked) => setConfig((prev) => ({ ...prev, enabled: checked }))}
            />
            <Label htmlFor="master-overlay-toggle" className="cursor-pointer text-xs font-medium">
              {config.enabled ? "Overlays Enabled" : "Overlays Bypassed"}
            </Label>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-1.5">
            <Switch
              id="default-preset-toggle"
              checked={isDefault}
              onCheckedChange={setIsDefault}
            />
            <Label htmlFor="default-preset-toggle" className="cursor-pointer text-xs text-muted-foreground">
              Default Kit
            </Label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-transparent"
            onClick={startNewPreset}
          >
            <Plus className="h-3.5 w-3.5" />
            New Preset
          </Button>
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={saving || !presetName.trim()}
            onClick={() => void handleSavePreset()}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving…" : selectedPresetId ? "Update Preset" : "Save Preset"}
          </Button>
        </div>
      </div>

      {/* Main Studio Grid: 16:9 Live Preview Canvas + Controls */}
      <div className="grid gap-6 xl:grid-cols-[1fr_minmax(0,430px)]">
        {/* Left Column: 16:9 Preview Canvas & Saved Presets */}
        <div className="space-y-6">
          <Card className="overflow-hidden border-border bg-card">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/80 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                  LIVE PREVIEW
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  16:9 · 1920×1080 · {activeLayerCount}{" "}
                  {activeLayerCount === 1 ? "active layer" : "active layers"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant={showSafeGrid ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => setShowSafeGrid((prev) => !prev)}
                >
                  <Grid2x2 className="h-3.5 w-3.5" />
                  Safe Area
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 text-xs text-muted-foreground"
                  onClick={() => setConfig(createDefaultOverlayConfig())}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-4">
              {/* 16:9 Broadcast Stage */}
              <div
                className="relative aspect-video w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl select-none"
                style={{ fontFamily: activeFontCss }}
              >
                {/* Simulated dark studio video backdrop */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(225,29,72,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(56,189,248,0.12),transparent_55%),linear-gradient(180deg,#09090b_0%,#111116_60%,#09090b_100%)]"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 opacity-20"
                  style={{
                    backgroundImage:
                      "radial-gradient(rgba(255,255,255,0.22) 1px, transparent 1px)",
                    backgroundSize: "24px 24px",
                  }}
                />

                {/* Subtle center program cue */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="text-center opacity-25">
                    <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-zinc-400">
                      PROGRAM FEED · 16:9
                    </p>
                  </div>
                </div>

                {/* Broadcast Safe-Area Guide */}
                {showSafeGrid && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-[5%] border border-dashed border-amber-400/40"
                  >
                    <div className="absolute inset-[5%] border border-dashed border-sky-400/35" />
                  </div>
                )}

                {/* Master Disabled Notice */}
                {!config.enabled && (
                  <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 backdrop-blur-[1px]">
                    <div className="rounded-lg border border-zinc-700 bg-zinc-900/90 px-4 py-2.5 text-center">
                      <p className="text-xs font-semibold text-zinc-100">
                        Overlays Disabled
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Your video will stream cleanly with no graphics applied.
                      </p>
                    </div>
                  </div>
                )}

                {/* 1. Watermark Logo */}
                {config.enabled && config.watermark.enabled && config.watermark.url.trim() && (
                  <div
                    className={cn(
                      "absolute z-20 transition-all duration-200",
                      cornerPositionClass(config.watermark.position),
                    )}
                    style={{
                      width: `${Math.round(config.watermark.scale * 100)}%`,
                      opacity: config.watermark.opacity,
                    }}
                  >
                    {!logoError ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={config.watermark.url}
                        alt="Channel logo watermark preview"
                        className="h-auto w-full object-contain drop-shadow-md"
                        onError={() => setLogoError(true)}
                      />
                    ) : (
                      <div className="flex items-center justify-center rounded border border-zinc-700 bg-zinc-900/80 px-2 py-1.5 text-[10px] text-zinc-300">
                        Logo URL preview unavailable
                      </div>
                    )}
                  </div>
                )}

                {/* 2. Now Playing Badge */}
                {config.enabled &&
                  config.nowPlaying.enabled &&
                  config.nowPlaying.trackTitle.trim() && (
                    <div
                      className={cn(
                        "absolute z-20 max-w-[44%] overflow-hidden rounded-md bg-zinc-950/85 shadow-lg backdrop-blur-sm transition-all duration-200",
                        cornerPositionClass(config.nowPlaying.position),
                      )}
                      style={{
                        borderLeft: `4px solid ${config.brand.accentColor}`,
                      }}
                    >
                      <div className="px-3 py-1.5">
                        <p
                          className="truncate text-[9px] font-bold uppercase tracking-widest"
                          style={{ color: config.brand.accentColor }}
                        >
                          {config.nowPlaying.prefix || "NOW PLAYING"}
                        </p>
                        <p className="truncate text-xs font-semibold text-white">
                          {config.nowPlaying.trackTitle}
                        </p>
                      </div>
                    </div>
                  )}

                {/* 3. Pre-Stream Countdown Timer */}
                {config.enabled && config.countdown.enabled && (
                  <div
                    className={cn(
                      "absolute z-20 min-w-[140px] rounded-lg bg-zinc-950/90 px-4 py-2.5 text-center shadow-xl backdrop-blur-sm transition-all duration-200",
                      config.countdown.position === "center" &&
                        "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
                      config.countdown.position === "top-right" &&
                        (tickerHasTop ? "right-4 top-11" : "right-4 top-4"),
                      config.countdown.position === "bottom-right" &&
                        (tickerHasBottom ? "right-4 bottom-11" : "right-4 bottom-4"),
                    )}
                    style={{
                      borderTop: `3px solid ${config.brand.accentColor}`,
                    }}
                  >
                    <p
                      className="text-[9px] font-bold uppercase tracking-[0.2em]"
                      style={{ color: config.brand.accentColor }}
                    >
                      {config.countdown.label || "STARTING IN"}
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-white tabular-nums sm:text-3xl">
                      {formatCountdown(remainingSeconds)}
                    </p>
                  </div>
                )}

                {/* 4. Lower-Third Banner */}
                {config.enabled &&
                  config.lowerThird.enabled &&
                  (config.lowerThird.headline.trim() || config.lowerThird.subtitle.trim()) && (
                    <div
                      className={cn(
                        "absolute z-20 max-w-[54%] overflow-hidden rounded-md bg-zinc-950/85 shadow-xl backdrop-blur-sm transition-all duration-200",
                        tickerHasBottom ? "bottom-11" : "bottom-4",
                        config.lowerThird.position === "bottom-right" ? "right-4" : "left-4",
                      )}
                      style={{
                        borderLeft: `5px solid ${config.brand.accentColor}`,
                      }}
                    >
                      <div className="px-3.5 py-2">
                        {config.lowerThird.headline.trim() && (
                          <p className="truncate text-sm font-bold leading-tight text-white sm:text-base">
                            {config.lowerThird.headline}
                          </p>
                        )}
                        {config.lowerThird.subtitle.trim() && (
                          <p className="mt-0.5 truncate text-[11px] text-zinc-300">
                            {config.lowerThird.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                {/* 5. Scrolling Ticker Banner */}
                {config.enabled && config.ticker.enabled && config.ticker.text.trim() && (
                  <div
                    className={cn(
                      "absolute inset-x-0 z-20 flex h-8 items-center overflow-hidden bg-zinc-950/90",
                      config.ticker.position === "top" ? "top-0" : "bottom-0",
                    )}
                    style={{
                      borderTop:
                        config.ticker.position === "bottom"
                          ? `2px solid ${config.brand.accentColor}`
                          : undefined,
                      borderBottom:
                        config.ticker.position === "top"
                          ? `2px solid ${config.brand.accentColor}`
                          : undefined,
                    }}
                  >
                    <div
                      className="whitespace-nowrap text-xs font-medium text-white"
                      style={{
                        animation: `liveit-ticker-scroll ${tickerDurationSeconds}s linear infinite`,
                      }}
                    >
                      {config.ticker.text}
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Saved Brand Kits / Presets */}
          <Card className="border-border bg-card">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Layers className="h-4 w-4 text-primary" />
                    Saved Brand Kits
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Reuse consistent channel graphics across live streams and 24/7 playlists.
                  </CardDescription>
                </div>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {presets.length} saved
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Loading saved Brand Kits…
                </p>
              ) : presets.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-8 text-center">
                  <Sparkles className="h-5 w-5 text-muted-foreground" />
                  <p className="text-xs font-medium text-foreground">No saved Brand Kits yet</p>
                  <p className="max-w-xs text-[11px] text-muted-foreground">
                    Customize your logo, lower-third, and widgets above, then click Save Preset.
                  </p>
                </div>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {presets.map((preset) => {
                    const active = preset.id === selectedPresetId
                    return (
                      <div
                        key={preset.id}
                        className={cn(
                          "group flex items-center justify-between gap-2 rounded-lg border p-3 transition-colors",
                          active
                            ? "border-primary bg-primary/10"
                            : "border-border bg-background/60 hover:border-border/80 hover:bg-secondary/40",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => selectPreset(preset)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/20"
                            style={{ backgroundColor: preset.config.brand.accentColor }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-foreground">
                                {preset.name}
                              </span>
                              {preset.isDefault && (
                                <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                              )}
                            </div>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {preset.config.enabled ? "Active graphics" : "Bypassed"}
                            </p>
                          </div>
                        </button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                          aria-label={`Delete ${preset.name}`}
                          onClick={() => setDeleteTarget(preset)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Inspector Controls */}
        <Card className="h-fit border-border bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Overlay Inspector</CardTitle>
            <CardDescription className="text-xs">
              Configure your channel branding and interactive broadcast widgets.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="brand" className="space-y-4">
              <TabsList className="grid w-full grid-cols-4">
                <TabsTrigger value="brand" className="text-xs">
                  Brand
                </TabsTrigger>
                <TabsTrigger value="lower-third" className="text-xs">
                  Banner
                </TabsTrigger>
                <TabsTrigger value="now-playing" className="text-xs">
                  Track
                </TabsTrigger>
                <TabsTrigger value="widgets" className="text-xs">
                  Widgets
                </TabsTrigger>
              </TabsList>

              {/* Tab 1: Brand & Logo Watermark */}
              <TabsContent value="brand" className="space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Palette className="h-3.5 w-3.5 text-primary" />
                    Brand Theme
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs">Accent Color</Label>
                    <div className="flex flex-wrap items-center gap-2">
                      {ACCENT_SWATCHES.map((swatch) => (
                        <button
                          key={swatch.hex}
                          type="button"
                          title={swatch.name}
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              brand: { ...prev.brand, accentColor: swatch.hex },
                            }))
                          }
                          className={cn(
                            "h-7 w-7 rounded-full border-2 transition-transform hover:scale-105",
                            config.brand.accentColor.toLowerCase() === swatch.hex
                              ? "border-white ring-2 ring-primary/50"
                              : "border-transparent",
                          )}
                          style={{ backgroundColor: swatch.hex }}
                        />
                      ))}
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          aria-label="Custom accent color"
                          value={config.brand.accentColor}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              brand: { ...prev.brand, accentColor: e.target.value },
                            }))
                          }
                          className="h-7 w-8 cursor-pointer rounded border border-border bg-transparent p-0.5"
                        />
                        <Input
                          value={config.brand.accentColor}
                          maxLength={7}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              brand: { ...prev.brand, accentColor: e.target.value },
                            }))
                          }
                          className="h-7 w-24 bg-background font-mono text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs">Font Family</Label>
                    <Select
                      value={config.brand.fontFamily}
                      onValueChange={(value: OverlayFontFamily) =>
                        setConfig((prev) => ({
                          ...prev,
                          brand: { ...prev.brand, fontFamily: value },
                        }))
                      }
                    >
                      <SelectTrigger className="bg-background text-xs">
                        <SelectValue placeholder="Choose a font" />
                      </SelectTrigger>
                      <SelectContent>
                        {OVERLAY_FONT_OPTIONS.map((font) => (
                          <SelectItem key={font.value} value={font.value} className="text-xs">
                            {font.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <ImageIcon className="h-3.5 w-3.5 text-primary" />
                      Logo Watermark
                    </div>
                    <Switch
                      checked={config.watermark.enabled}
                      onCheckedChange={(checked) =>
                        setConfig((prev) => ({
                          ...prev,
                          watermark: { ...prev.watermark, enabled: checked },
                        }))
                      }
                      aria-label="Toggle logo watermark"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs">Upload Channel Logo (PNG / WebP / JPEG, max 2 MB)</Label>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      className="hidden"
                      onChange={(e) => void handleLogoFileChange(e)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full justify-center gap-2 border-dashed border-border bg-background/60 hover:bg-secondary/60"
                      disabled={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      {uploadingLogo ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Uploading logo…
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4" />
                          Upload Logo Image
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="watermark-url" className="text-xs text-muted-foreground">
                      Or paste an HTTPS Logo URL (optional)
                    </Label>
                    <Input
                      id="watermark-url"
                      value={config.watermark.url}
                      onChange={(e) => {
                        setLogoError(false)
                        setConfig((prev) => ({
                          ...prev,
                          watermark: { ...prev.watermark, url: e.target.value },
                        }))
                      }}
                      placeholder="https://cdn.yourchannel.com/logo.png"
                      className="bg-background font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs">Corner Position</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {OVERLAY_CORNERS.map((corner) => (
                        <button
                          key={corner}
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              watermark: { ...prev.watermark, position: corner },
                            }))
                          }
                          className={cn(
                            "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                            config.watermark.position === corner
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {CORNER_LABELS[corner]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <Label className="text-xs">Opacity</Label>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {Math.round(config.watermark.opacity * 100)}%
                      </span>
                    </div>
                    <Slider
                      value={[Math.round(config.watermark.opacity * 100)]}
                      min={10}
                      max={100}
                      step={5}
                      onValueChange={([val]) =>
                        setConfig((prev) => ({
                          ...prev,
                          watermark: { ...prev.watermark, opacity: (val ?? 85) / 100 },
                        }))
                      }
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <Label className="text-xs">Size</Label>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {Math.round(config.watermark.scale * 100)}% width
                      </span>
                    </div>
                    <Slider
                      value={[Math.round(config.watermark.scale * 100)]}
                      min={5}
                      max={35}
                      step={1}
                      onValueChange={([val]) =>
                        setConfig((prev) => ({
                          ...prev,
                          watermark: { ...prev.watermark, scale: (val ?? 14) / 100 },
                        }))
                      }
                    />
                  </div>
                </div>
              </TabsContent>

              {/* Tab 2: Lower-Third Banner */}
              <TabsContent value="lower-third" className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Type className="h-3.5 w-3.5 text-primary" />
                    Lower-Third Banner
                  </div>
                  <Switch
                    checked={config.lowerThird.enabled}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({
                        ...prev,
                        lowerThird: { ...prev.lowerThird, enabled: checked },
                      }))
                    }
                    aria-label="Toggle lower-third banner"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="lt-headline" className="text-xs">
                    Headline
                  </Label>
                  <Input
                    id="lt-headline"
                    maxLength={80}
                    value={config.lowerThird.headline}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        lowerThird: { ...prev.lowerThird, headline: e.target.value },
                      }))
                    }
                    placeholder="Creator Name or Show Title"
                    className="bg-background text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="lt-subtitle" className="text-xs">
                    Subtitle
                  </Label>
                  <Input
                    id="lt-subtitle"
                    maxLength={120}
                    value={config.lowerThird.subtitle}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        lowerThird: { ...prev.lowerThird, subtitle: e.target.value },
                      }))
                    }
                    placeholder="Host · @yourhandle · Live Q&A"
                    className="bg-background text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Alignment</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["bottom-left", "bottom-right"] as LowerThirdPosition[]).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            lowerThird: { ...prev.lowerThird, position: pos },
                          }))
                        }
                        className={cn(
                          "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                          config.lowerThird.position === pos
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {pos === "bottom-left" ? "Bottom Left" : "Bottom Right"}
                      </button>
                    ))}
                  </div>
                </div>
              </TabsContent>

              {/* Tab 3: Dynamic Now Playing Badge */}
              <TabsContent value="now-playing" className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Music2 className="h-3.5 w-3.5 text-primary" />
                    Now Playing Badge
                  </div>
                  <Switch
                    checked={config.nowPlaying.enabled}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({
                        ...prev,
                        nowPlaying: { ...prev.nowPlaying, enabled: checked },
                      }))
                    }
                    aria-label="Toggle Now Playing badge"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Automatically updates with the active video title during 24/7 playlist broadcasts.
                </p>

                <div className="space-y-2">
                  <Label htmlFor="np-prefix" className="text-xs">
                    Badge Prefix
                  </Label>
                  <Input
                    id="np-prefix"
                    maxLength={24}
                    value={config.nowPlaying.prefix}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        nowPlaying: { ...prev.nowPlaying, prefix: e.target.value },
                      }))
                    }
                    placeholder="NOW PLAYING"
                    className="bg-background text-xs uppercase"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="np-track" className="text-xs">
                    Default / Preview Track Title
                  </Label>
                  <Input
                    id="np-track"
                    maxLength={100}
                    value={config.nowPlaying.trackTitle}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        nowPlaying: { ...prev.nowPlaying, trackTitle: e.target.value },
                      }))
                    }
                    placeholder="Midnight Lo-Fi Session — Episode 12"
                    className="bg-background text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Corner Position</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {OVERLAY_CORNERS.map((corner) => (
                      <button
                        key={corner}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            nowPlaying: { ...prev.nowPlaying, position: corner },
                          }))
                        }
                        className={cn(
                          "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                          config.nowPlaying.position === corner
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {CORNER_LABELS[corner]}
                      </button>
                    ))}
                  </div>
                </div>
              </TabsContent>

              {/* Tab 4: Countdown Timer & Scrolling Ticker */}
              <TabsContent value="widgets" className="space-y-5">
                {/* Countdown */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <Clock className="h-3.5 w-3.5 text-primary" />
                      Pre-Stream Countdown
                    </div>
                    <Switch
                      checked={config.countdown.enabled}
                      onCheckedChange={(checked) =>
                        setConfig((prev) => ({
                          ...prev,
                          countdown: { ...prev.countdown, enabled: checked },
                        }))
                      }
                      aria-label="Toggle pre-stream countdown"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="cd-label" className="text-xs">
                      Countdown Label
                    </Label>
                    <Input
                      id="cd-label"
                      maxLength={40}
                      value={config.countdown.label}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          countdown: { ...prev.countdown, label: e.target.value },
                        }))
                      }
                      placeholder="STARTING IN"
                      className="bg-background text-xs uppercase"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="cd-duration" className="text-xs">
                        Duration (seconds)
                      </Label>
                      <Input
                        id="cd-duration"
                        type="number"
                        min={10}
                        max={3600}
                        value={config.countdown.durationSeconds}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10)
                          setConfig((prev) => ({
                            ...prev,
                            countdown: {
                              ...prev.countdown,
                              durationSeconds: Number.isNaN(parsed)
                                ? 60
                                : Math.max(10, Math.min(3600, parsed)),
                            },
                          }))
                        }}
                        className="bg-background font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-xs">Placement</Label>
                      <Select
                        value={config.countdown.position}
                        onValueChange={(value: CountdownPosition) =>
                          setConfig((prev) => ({
                            ...prev,
                            countdown: { ...prev.countdown, position: value },
                          }))
                        }
                      >
                        <SelectTrigger className="bg-background text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="center" className="text-xs">
                            Center Stage
                          </SelectItem>
                          <SelectItem value="top-right" className="text-xs">
                            Top Right
                          </SelectItem>
                          <SelectItem value="bottom-right" className="text-xs">
                            Bottom Right
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                {/* Scrolling Ticker */}
                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                      Scrolling Ticker Banner
                    </div>
                    <Switch
                      checked={config.ticker.enabled}
                      onCheckedChange={(checked) =>
                        setConfig((prev) => ({
                          ...prev,
                          ticker: { ...prev.ticker, enabled: checked },
                        }))
                      }
                      aria-label="Toggle scrolling ticker"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="ticker-text" className="text-xs">
                      Ticker Message
                    </Label>
                    <Input
                      id="ticker-text"
                      maxLength={240}
                      value={config.ticker.text}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          ticker: { ...prev.ticker, text: e.target.value },
                        }))
                      }
                      placeholder="Announcement, schedule update, or call to action…"
                      className="bg-background text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label className="text-xs">Edge</Label>
                      <Select
                        value={config.ticker.position}
                        onValueChange={(value: TickerPosition) =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: { ...prev.ticker, position: value },
                          }))
                        }
                      >
                        <SelectTrigger className="bg-background text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="bottom" className="text-xs">
                            Bottom Bar
                          </SelectItem>
                          <SelectItem value="top" className="text-xs">
                            Top Bar
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label className="text-xs">Scroll Speed</Label>
                      <Select
                        value={config.ticker.speed}
                        onValueChange={(value: TickerSpeed) =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: { ...prev.ticker, speed: value },
                          }))
                        }
                      >
                        <SelectTrigger className="bg-background text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="slow" className="text-xs">
                            Slow
                          </SelectItem>
                          <SelectItem value="medium" className="text-xs">
                            Medium
                          </SelectItem>
                          <SelectItem value="fast" className="text-xs">
                            Fast
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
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
            <AlertDialogTitle>Delete Brand Kit preset?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove{" "}
              <span className="font-medium text-foreground">{deleteTarget?.name}</span> from your
              saved broadcast presets.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void handleDeletePreset()
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting…" : "Delete preset"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
