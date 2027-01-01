import { z } from "zod"

export const OVERLAY_CORNERS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const

export type OverlayCorner = (typeof OVERLAY_CORNERS)[number]

export const LOWER_THIRD_POSITIONS = ["bottom-left", "bottom-right"] as const
export type LowerThirdPosition = (typeof LOWER_THIRD_POSITIONS)[number]

export const COUNTDOWN_POSITIONS = ["center", "top-right", "bottom-right"] as const
export type CountdownPosition = (typeof COUNTDOWN_POSITIONS)[number]

export const TICKER_POSITIONS = ["top", "bottom"] as const
export type TickerPosition = (typeof TICKER_POSITIONS)[number]

export const TICKER_SPEEDS = ["slow", "medium", "fast"] as const
export type TickerSpeed = (typeof TICKER_SPEEDS)[number]

export const OVERLAY_FONT_FAMILIES = [
  "inter",
  "geist",
  "roboto",
  "montserrat",
  "oswald",
  "jetbrains-mono",
] as const

export type OverlayFontFamily = (typeof OVERLAY_FONT_FAMILIES)[number]

export interface BrandStyleConfig {
  accentColor: string
  fontFamily: OverlayFontFamily
}

export interface WatermarkOverlayConfig {
  enabled: boolean
  url: string
  position: OverlayCorner
  opacity: number
  scale: number
}

export interface LowerThirdOverlayConfig {
  enabled: boolean
  headline: string
  subtitle: string
  position: LowerThirdPosition
}

export interface NowPlayingOverlayConfig {
  enabled: boolean
  prefix: string
  trackTitle: string
  position: OverlayCorner
}

export interface CountdownOverlayConfig {
  enabled: boolean
  label: string
  durationSeconds: number
  position: CountdownPosition
}

export interface TickerOverlayConfig {
  enabled: boolean
  text: string
  speed: TickerSpeed
  position: TickerPosition
}

export interface OverlayConfig {
  enabled: boolean
  brand: BrandStyleConfig
  watermark: WatermarkOverlayConfig
  lowerThird: LowerThirdOverlayConfig
  nowPlaying: NowPlayingOverlayConfig
  countdown: CountdownOverlayConfig
  ticker: TickerOverlayConfig
}

export interface OverlayPreset {
  id: string
  name: string
  isDefault: boolean
  config: OverlayConfig
  createdAt: string
  updatedAt: string
}

export interface OverlayPresetRecord {
  id: string
  userId: string
  name: string
  isDefault: boolean
  config: unknown
  createdAt: Date
  updatedAt: Date
}

export interface OverlayPresetDelegate {
  findMany(args: {
    where: { userId: string }
    orderBy: Array<{ isDefault: "desc" } | { updatedAt: "desc" }> | { updatedAt: "desc" }
  }): Promise<OverlayPresetRecord[]>
  findFirst(args: {
    where: { id: string; userId: string }
  }): Promise<OverlayPresetRecord | null>
  create(args: {
    data: {
      userId: string
      name: string
      isDefault: boolean
      config: OverlayConfig
    }
  }): Promise<OverlayPresetRecord>
  update(args: {
    where: { id: string }
    data: {
      name?: string
      isDefault?: boolean
      config?: OverlayConfig
    }
  }): Promise<OverlayPresetRecord>
  updateMany(args: {
    where: { userId: string; isDefault?: boolean; id?: { not: string } }
    data: { isDefault: boolean }
  }): Promise<{ count: number }>
  deleteMany(args: {
    where: { id: string; userId: string }
  }): Promise<{ count: number }>
}

export const OVERLAY_FONT_OPTIONS: ReadonlyArray<{
  value: OverlayFontFamily
  label: string
  cssFamily: string
}> = [
  { value: "inter", label: "Inter", cssFamily: "Inter, ui-sans-serif, system-ui, sans-serif" },
  { value: "geist", label: "Geist Sans", cssFamily: "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif" },
  { value: "roboto", label: "Roboto", cssFamily: "Roboto, ui-sans-serif, system-ui, sans-serif" },
  { value: "montserrat", label: "Montserrat", cssFamily: "Montserrat, ui-sans-serif, system-ui, sans-serif" },
  { value: "oswald", label: "Oswald", cssFamily: "Oswald, Impact, ui-sans-serif, sans-serif" },
  { value: "jetbrains-mono", label: "JetBrains Mono", cssFamily: "var(--font-geist-mono), ui-monospace, monospace" },
]

export const DEFAULT_OVERLAY_CONFIG: OverlayConfig = {
  enabled: true,
  brand: {
    accentColor: "#e11d48",
    fontFamily: "inter",
  },
  watermark: {
    enabled: false,
    url: "",
    position: "top-right",
    opacity: 0.85,
    scale: 0.14,
  },
  lowerThird: {
    enabled: true,
    headline: "Live Creator Broadcast",
    subtitle: "Subscribe & join the chat",
    position: "bottom-left",
  },
  nowPlaying: {
    enabled: false,
    prefix: "NOW PLAYING",
    trackTitle: "Midnight Lo-Fi Session — Episode 12",
    position: "top-left",
  },
  countdown: {
    enabled: false,
    label: "STARTING IN",
    durationSeconds: 300,
    position: "center",
  },
  ticker: {
    enabled: false,
    text: "Welcome to the stream! Drop your questions in chat and stay tuned for the next segment.",
    speed: "medium",
    position: "bottom",
  },
}

export function createDefaultOverlayConfig(): OverlayConfig {
  return {
    enabled: DEFAULT_OVERLAY_CONFIG.enabled,
    brand: { ...DEFAULT_OVERLAY_CONFIG.brand },
    watermark: { ...DEFAULT_OVERLAY_CONFIG.watermark },
    lowerThird: { ...DEFAULT_OVERLAY_CONFIG.lowerThird },
    nowPlaying: { ...DEFAULT_OVERLAY_CONFIG.nowPlaying },
    countdown: { ...DEFAULT_OVERLAY_CONFIG.countdown },
    ticker: { ...DEFAULT_OVERLAY_CONFIG.ticker },
  }
}

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

export function isSafeAssetUrl(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:") return false
    const host = parsed.hostname.toLowerCase()
    if (
      !host ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

export const overlayConfigSchema = z.object({
  enabled: z.boolean().default(true),
  brand: z
    .object({
      accentColor: z
        .string()
        .trim()
        .regex(HEX_COLOR_PATTERN, "Accent color must be a 6-digit hex color (e.g. #e11d48)")
        .default("#e11d48"),
      fontFamily: z.enum(OVERLAY_FONT_FAMILIES).default("inter"),
    })
    .default(DEFAULT_OVERLAY_CONFIG.brand),
  watermark: z
    .object({
      enabled: z.boolean().default(false),
      url: z
        .string()
        .trim()
        .max(1000, "Logo URL is too long")
        .refine(isSafeAssetUrl, "Logo URL must be a valid public https:// URL")
        .default(""),
      position: z.enum(OVERLAY_CORNERS).default("top-right"),
      opacity: z.number().min(0.1).max(1).default(0.85),
      scale: z.number().min(0.05).max(0.35).default(0.14),
    })
    .default(DEFAULT_OVERLAY_CONFIG.watermark),
  lowerThird: z
    .object({
      enabled: z.boolean().default(false),
      headline: z.string().trim().max(80, "Headline must be 80 characters or fewer").default(""),
      subtitle: z.string().trim().max(120, "Subtitle must be 120 characters or fewer").default(""),
      position: z.enum(LOWER_THIRD_POSITIONS).default("bottom-left"),
    })
    .default(DEFAULT_OVERLAY_CONFIG.lowerThird),
  nowPlaying: z
    .object({
      enabled: z.boolean().default(false),
      prefix: z.string().trim().max(24, "Badge label must be 24 characters or fewer").default("NOW PLAYING"),
      trackTitle: z.string().trim().max(100, "Track title must be 100 characters or fewer").default(""),
      position: z.enum(OVERLAY_CORNERS).default("top-left"),
    })
    .default(DEFAULT_OVERLAY_CONFIG.nowPlaying),
  countdown: z
    .object({
      enabled: z.boolean().default(false),
      label: z.string().trim().max(40, "Countdown label must be 40 characters or fewer").default("STARTING IN"),
      durationSeconds: z.number().int().min(10).max(3600).default(300),
      position: z.enum(COUNTDOWN_POSITIONS).default("center"),
    })
    .default(DEFAULT_OVERLAY_CONFIG.countdown),
  ticker: z
    .object({
      enabled: z.boolean().default(false),
      text: z.string().trim().max(240, "Ticker text must be 240 characters or fewer").default(""),
      speed: z.enum(TICKER_SPEEDS).default("medium"),
      position: z.enum(TICKER_POSITIONS).default("bottom"),
    })
    .default(DEFAULT_OVERLAY_CONFIG.ticker),
})

export const createOverlayPresetSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Preset name is required")
    .max(80, "Preset name must be 80 characters or fewer"),
  isDefault: z.boolean().optional().default(false),
  config: overlayConfigSchema,
})

export const updateOverlayPresetSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Preset name cannot be empty")
      .max(80, "Preset name must be 80 characters or fewer")
      .optional(),
    isDefault: z.boolean().optional(),
    config: overlayConfigSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields provided to update",
  })

export function parseOverlayConfig(raw: unknown): OverlayConfig {
  const parsed = overlayConfigSchema.safeParse(raw)
  return parsed.success ? parsed.data : createDefaultOverlayConfig()
}

export function serializeOverlayPreset(record: OverlayPresetRecord): OverlayPreset {
  return {
    id: record.id,
    name: record.name,
    isDefault: record.isDefault,
    config: parseOverlayConfig(record.config),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  }
}
