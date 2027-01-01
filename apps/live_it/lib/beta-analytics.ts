export type BetaAnalyticsEventName = "beta_cta_click" | "creator_start_click"

export interface BetaAnalyticsInput {
  location: string
  destination: string
}

export interface BetaAnalyticsPayload {
  event: BetaAnalyticsEventName
  location: string
  destination: string
}

export const BETA_ANALYTICS_DOM_EVENT = "permarelay:beta-analytics"

const ALLOWED_EVENTS: ReadonlySet<BetaAnalyticsEventName> = new Set([
  "beta_cta_click",
  "creator_start_click",
])

/**
 * Strips query parameters, hashes, and origins so no accidental PII or tokens
 * in URLs can ever be recorded.
 */
function sanitizeDestination(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return "/"

  const withoutQueryOrHash = trimmed.split(/[?#]/)[0] || "/"

  if (withoutQueryOrHash.startsWith("/")) {
    return withoutQueryOrHash.slice(0, 120)
  }

  try {
    const parsed = new URL(withoutQueryOrHash)
    return (parsed.pathname || "/").slice(0, 120)
  } catch {
    return "/"
  }
}

function sanitizeLocation(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")

  return (normalized || "unknown").slice(0, 64)
}

function getSafeBeaconEndpoint(): string | null {
  const raw = process.env.NEXT_PUBLIC_BETA_ANALYTICS_ENDPOINT?.trim()
  if (!raw) return null

  if (raw.startsWith("/")) {
    return raw
  }

  try {
    const parsed = new URL(raw)
    if (parsed.protocol === "https:") {
      return parsed.toString()
    }
  } catch {
    return null
  }

  return null
}

/**
 * Records an anonymized, PII-free beta conversion event containing only
 * `event`, `location`, and `destination`. Safe to call in SSR and browsers.
 */
export function trackBetaConversionEvent(
  event: BetaAnalyticsEventName,
  input: BetaAnalyticsInput,
): BetaAnalyticsPayload | null {
  if (!ALLOWED_EVENTS.has(event)) {
    return null
  }

  const payload: BetaAnalyticsPayload = {
    event,
    location: sanitizeLocation(input.location),
    destination: sanitizeDestination(input.destination),
  }

  if (typeof window === "undefined") {
    return payload
  }

  try {
    window.dispatchEvent(
      new CustomEvent<BetaAnalyticsPayload>(BETA_ANALYTICS_DOM_EVENT, {
        detail: payload,
      }),
    )
  } catch {
    // Never block user navigation if CustomEvent dispatch fails.
  }

  const endpoint = getSafeBeaconEndpoint()
  if (
    endpoint &&
    typeof navigator !== "undefined" &&
    typeof navigator.sendBeacon === "function"
  ) {
    try {
      const body = new Blob([JSON.stringify(payload)], {
        type: "application/json",
      })
      navigator.sendBeacon(endpoint, body)
    } catch {
      // Never block user navigation if sendBeacon fails.
    }
  }

  return payload
}
