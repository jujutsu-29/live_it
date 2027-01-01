export type DestinationPlatform =
  | "youtube"
  | "twitch"
  | "kick"
  | "facebook"
  | "linkedin"
  | "custom_rtmp";

export type AnalyticsSource = "provider_api" | "relay_telemetry" | "unavailable";

export type DestinationConnectionStatus =
  | "connected"
  | "disconnected"
  | "unauthorized"
  | "error";

export interface DestinationRecord {
  id: string;
  userId: string;
  platform: DestinationPlatform | string;
  label: string;
  isEnabled: boolean;
  lastConnectedAt: Date | string | null;
}

export interface AudienceSample {
  destinationId: string;
  userId: string;
  platform: DestinationPlatform | string;
  label: string;
  sampledAt: string;
  source: AnalyticsSource;
  liveViewers: number | null;
  peakViewers: number | null;
  watchTimeMinutes: number | null;
  status: DestinationConnectionStatus;
  statusDetail?: string | null;
}

export interface DestinationAudienceSnapshot {
  destinationId: string;
  platform: DestinationPlatform;
  label: string;
  isEnabled: boolean;
  connectionStatus: DestinationConnectionStatus;
  statusDetail: string | null;
  source: AnalyticsSource;
  liveViewers: number | null;
  peakViewers: number | null;
  watchTimeMinutes: number | null;
  freshnessAt: string | null;
  isStale: boolean;
  timezone: string;
  sampleCount: number;
  dedupedSampleCount: number;
}

export interface GrossMetricsSummary {
  grossLiveViewers: number | null;
  grossPeakViewersSum: number | null;
  grossWatchTimeMinutes: number | null;
  reportingDestinations: number;
  totalDestinations: number;
  unavailableDestinations: number;
  connectedDestinations: number;
  /** Always false: cross-platform viewer overlap cannot be deduplicated. */
  isUniqueViewerCount: false;
  grossLabel: string;
}

export interface AudienceComparisonReport {
  userId: string;
  timezone: string;
  generatedAt: string;
  staleThresholdSeconds: number;
  overlapDisclosure: string;
  summary: GrossMetricsSummary;
  destinations: DestinationAudienceSnapshot[];
}

export interface AggregateAudienceOptions {
  userId: string;
  destinations: readonly DestinationRecord[];
  samples?: readonly AudienceSample[];
  timezone?: string | null;
  now?: Date | string | number;
  staleThresholdMs?: number;
}
