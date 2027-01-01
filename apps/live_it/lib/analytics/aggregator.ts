import type {
  AggregateAudienceOptions,
  AnalyticsSource,
  AudienceComparisonReport,
  AudienceSample,
  DestinationAudienceSnapshot,
  DestinationConnectionStatus,
  DestinationPlatform,
  DestinationRecord,
  GrossMetricsSummary,
} from "./types";

export const DEFAULT_STALE_THRESHOLD_MS = 5 * 60 * 1000;

export const OVERLAP_DISCLOSURE =
  "Cross-platform figures are provider-reported per destination and may include overlapping viewers watching on more than one platform simultaneously. Gross sums are NOT unique combined viewers.";

export const GROSS_LABEL =
  "Gross per-destination sum (may overlap; not unique combined viewers)";

const KNOWN_PLATFORMS: ReadonlySet<string> = new Set<DestinationPlatform>([
  "youtube",
  "twitch",
  "kick",
  "facebook",
  "linkedin",
  "custom_rtmp",
]);

function normalizePlatform(value: string): DestinationPlatform {
  return KNOWN_PLATFORMS.has(value) ? (value as DestinationPlatform) : "custom_rtmp";
}

export function normalizeTimezone(timezone?: string | null): string {
  const candidate = (timezone ?? "").trim();
  if (!candidate) return "UTC";
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}

export function normalizeNullableCount(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

function parseTimestampMs(value: Date | string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function toIsoString(ms: number): string {
  return new Date(ms).toISOString();
}

function sampleMetricCompleteness(sample: AudienceSample): number {
  let score = 0;
  if (normalizeNullableCount(sample.liveViewers) !== null) score += 1;
  if (normalizeNullableCount(sample.peakViewers) !== null) score += 1;
  if (normalizeNullableCount(sample.watchTimeMinutes) !== null) score += 1;
  return score;
}

function statusPriority(status: DestinationConnectionStatus): number {
  switch (status) {
    case "connected":
      return 3;
    case "error":
      return 2;
    case "unauthorized":
      return 1;
    case "disconnected":
    default:
      return 0;
  }
}

/**
 * Deterministic deduplication key: (destinationId, sampledAt, source).
 */
export function buildSampleDedupeKey(sample: AudienceSample): string {
  const ts = parseTimestampMs(sample.sampledAt);
  const normalizedTs = ts !== null ? toIsoString(ts) : sample.sampledAt.trim();
  return `${sample.destinationId}|${normalizedTs}|${sample.source}`;
}

function choosePreferredSample(a: AudienceSample, b: AudienceSample): AudienceSample {
  const scoreA = sampleMetricCompleteness(a);
  const scoreB = sampleMetricCompleteness(b);
  if (scoreB !== scoreA) return scoreB > scoreA ? b : a;

  const statusA = statusPriority(a.status);
  const statusB = statusPriority(b.status);
  if (statusB !== statusA) return statusB > statusA ? b : a;

  const liveA = normalizeNullableCount(a.liveViewers) ?? -1;
  const liveB = normalizeNullableCount(b.liveViewers) ?? -1;
  if (liveB !== liveA) return liveB > liveA ? b : a;

  const peakA = normalizeNullableCount(a.peakViewers) ?? -1;
  const peakB = normalizeNullableCount(b.peakViewers) ?? -1;
  if (peakB !== peakA) return peakB > peakA ? b : a;

  const watchA = normalizeNullableCount(a.watchTimeMinutes) ?? -1;
  const watchB = normalizeNullableCount(b.watchTimeMinutes) ?? -1;
  if (watchB !== watchA) return watchB > watchA ? b : a;

  return a;
}

/**
 * Deduplicates samples by (destinationId, sampledAt, source) and returns them
 * sorted chronologically by sampledAt ascending (handling late out-of-order arrivals).
 */
export function deduplicateSamples(samples: readonly AudienceSample[]): AudienceSample[] {
  const byKey = new Map<string, AudienceSample>();
  for (const raw of samples) {
    const key = buildSampleDedupeKey(raw);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, raw);
    } else {
      byKey.set(key, choosePreferredSample(existing, raw));
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const ta = parseTimestampMs(a.sampledAt) ?? 0;
    const tb = parseTimestampMs(b.sampledAt) ?? 0;
    if (ta !== tb) return ta - tb;
    if (a.destinationId !== b.destinationId) {
      return a.destinationId.localeCompare(b.destinationId);
    }
    return a.source.localeCompare(b.source);
  });
}

function sumNullable(values: readonly (number | null)[]): number | null {
  let hasAny = false;
  let total = 0;
  for (const v of values) {
    if (v !== null) {
      hasAny = true;
      total += v;
    }
  }
  return hasAny ? total : null;
}

function deriveDefaultStatus(dest: DestinationRecord): {
  status: DestinationConnectionStatus;
  detail: string;
} {
  if (!dest.isEnabled) {
    return {
      status: "disconnected",
      detail: "Destination is paused in multistream settings.",
    };
  }
  const connectedMs = parseTimestampMs(dest.lastConnectedAt);
  if (connectedMs === null) {
    return {
      status: "disconnected",
      detail: "No active provider connection or analytics feed reported yet.",
    };
  }
  return {
    status: "connected",
    detail: "Connected, but provider analytics metrics are currently unavailable.",
  };
}

function buildSnapshotForDestination(
  dest: DestinationRecord,
  rawSamples: readonly AudienceSample[],
  dedupedSamples: readonly AudienceSample[],
  timezone: string,
  nowMs: number,
  staleThresholdMs: number,
): DestinationAudienceSnapshot {
  const platform = normalizePlatform(dest.platform);

  if (dedupedSamples.length === 0) {
    const fallback = deriveDefaultStatus(dest);
    return {
      destinationId: dest.id,
      platform,
      label: dest.label,
      isEnabled: dest.isEnabled,
      connectionStatus: fallback.status,
      statusDetail: fallback.detail,
      source: "unavailable",
      liveViewers: null,
      peakViewers: null,
      watchTimeMinutes: null,
      freshnessAt: null,
      isStale: true,
      timezone,
      sampleCount: rawSamples.length,
      dedupedSampleCount: 0,
    };
  }

  // Samples are sorted chronologically ascending, so the final entry is latest.
  const latest = dedupedSamples[dedupedSamples.length - 1];
  const latestTs = parseTimestampMs(latest.sampledAt);
  const freshnessAt = latestTs !== null ? toIsoString(latestTs) : null;
  const isStale = latestTs === null || nowMs - latestTs > staleThresholdMs;

  let peakViewers: number | null = null;
  let watchTimeMinutes: number | null = null;

  for (const sample of dedupedSamples) {
    const samplePeak = normalizeNullableCount(sample.peakViewers);
    const sampleLive = normalizeNullableCount(sample.liveViewers);
    const candidatePeak =
      samplePeak !== null && sampleLive !== null
        ? Math.max(samplePeak, sampleLive)
        : (samplePeak ?? sampleLive);

    if (candidatePeak !== null) {
      peakViewers = peakViewers === null ? candidatePeak : Math.max(peakViewers, candidatePeak);
    }

    const sampleWatch = normalizeNullableCount(sample.watchTimeMinutes);
    if (sampleWatch !== null) {
      watchTimeMinutes = sampleWatch;
    }
  }

  const latestLive = normalizeNullableCount(latest.liveViewers);
  const isProviderUnavailable =
    latest.status === "disconnected" ||
    latest.status === "unauthorized" ||
    latest.status === "error";

  const source: AnalyticsSource =
    latest.source === "unavailable" ||
    (isProviderUnavailable &&
      latestLive === null &&
      peakViewers === null &&
      watchTimeMinutes === null)
      ? "unavailable"
      : latest.source;

  return {
    destinationId: dest.id,
    platform,
    label: dest.label,
    isEnabled: dest.isEnabled,
    connectionStatus: latest.status,
    statusDetail: latest.statusDetail ?? null,
    source,
    liveViewers: latestLive,
    peakViewers,
    watchTimeMinutes,
    freshnessAt,
    isStale,
    timezone,
    sampleCount: rawSamples.length,
    dedupedSampleCount: dedupedSamples.length,
  };
}

export function aggregateAudienceComparison(
  options: AggregateAudienceOptions,
): AudienceComparisonReport {
  const {
    userId,
    destinations,
    samples = [],
    staleThresholdMs = DEFAULT_STALE_THRESHOLD_MS,
  } = options;

  const timezone = normalizeTimezone(options.timezone);
  const nowMs = parseTimestampMs(options.now) ?? Date.now();
  const safeThresholdMs =
    Number.isFinite(staleThresholdMs) && staleThresholdMs >= 0
      ? staleThresholdMs
      : DEFAULT_STALE_THRESHOLD_MS;

  // Enforce strict account scoping for both destinations and samples.
  const scopedDestinations = destinations.filter((d) => d.userId === userId);
  const scopedDestIds = new Set(scopedDestinations.map((d) => d.id));
  const scopedSamples = samples.filter(
    (s) => s.userId === userId && scopedDestIds.has(s.destinationId),
  );

  const rawByDest = new Map<string, AudienceSample[]>();
  for (const sample of scopedSamples) {
    const bucket = rawByDest.get(sample.destinationId);
    if (bucket) {
      bucket.push(sample);
    } else {
      rawByDest.set(sample.destinationId, [sample]);
    }
  }

  const snapshots = scopedDestinations.map((dest) => {
    const raw = rawByDest.get(dest.id) ?? [];
    const deduped = deduplicateSamples(raw);
    return buildSnapshotForDestination(dest, raw, deduped, timezone, nowMs, safeThresholdMs);
  });

  const reportingDestinations = snapshots.filter(
    (s) =>
      s.liveViewers !== null || s.peakViewers !== null || s.watchTimeMinutes !== null,
  ).length;
  const connectedDestinations = snapshots.filter(
    (s) => s.connectionStatus === "connected",
  ).length;

  const summary: GrossMetricsSummary = {
    grossLiveViewers: sumNullable(snapshots.map((s) => s.liveViewers)),
    grossPeakViewersSum: sumNullable(snapshots.map((s) => s.peakViewers)),
    grossWatchTimeMinutes: sumNullable(snapshots.map((s) => s.watchTimeMinutes)),
    reportingDestinations,
    totalDestinations: snapshots.length,
    unavailableDestinations: snapshots.length - reportingDestinations,
    connectedDestinations,
    isUniqueViewerCount: false,
    grossLabel: GROSS_LABEL,
  };

  return {
    userId,
    timezone,
    generatedAt: toIsoString(nowMs),
    staleThresholdSeconds: Math.round(safeThresholdMs / 1000),
    overlapDisclosure: OVERLAP_DISCLOSURE,
    summary,
    destinations: snapshots,
  };
}

/**
 * Formats a nullable audience metric for display without conflating null and 0.
 */
export function formatMetricValue(value: number | null): string {
  if (value === null) return "Unavailable";
  return value.toLocaleString("en-US");
}
