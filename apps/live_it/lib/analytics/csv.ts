import type { AudienceComparisonReport } from "./types";

const FORMULA_INJECTION_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) by prefixing cells
 * that start with '=', '+', '-', '@', tab, or carriage return with a single quote.
 */
export function neutralizeFormulaCell(value: string): string {
  if (FORMULA_INJECTION_PREFIX.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Escapes a value according to RFC-4180 and neutralizes spreadsheet formulas.
 */
export function csvEscapeField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const safe = typeof value === "string" ? neutralizeFormulaCell(raw) : raw;
  const needsQuoting =
    safe.includes(",") ||
    safe.includes('"') ||
    safe.includes("\n") ||
    safe.includes("\r") ||
    safe.startsWith("'");

  if (!needsQuoting) return safe;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const CSV_HEADERS = [
  "destination_id",
  "platform",
  "label",
  "connection_status",
  "source",
  "live_viewers",
  "live_viewers_state",
  "peak_viewers",
  "peak_viewers_state",
  "watch_time_minutes",
  "watch_time_state",
  "freshness_at",
  "is_stale",
  "timezone",
  "is_unique_viewer_count",
  "overlap_disclosure",
] as const;

export interface CsvExportOptions {
  requestedByUserId?: string;
}

/**
 * Serializes an account-scoped AudienceComparisonReport into RFC-4180 CSV.
 * Distinguishes null (empty value + "unavailable" state) from 0 ("0" + "reported" state).
 * Always includes overlap disclosure and is_unique_viewer_count=false.
 */
export function exportAudienceReportToCsv(
  report: AudienceComparisonReport,
  options?: CsvExportOptions,
): string {
  if (options?.requestedByUserId && options.requestedByUserId !== report.userId) {
    throw new Error("Account scope mismatch: cannot export another user's analytics report.");
  }

  const lines: string[] = [CSV_HEADERS.join(",")];

  for (const dest of report.destinations) {
    const row = [
      dest.destinationId,
      dest.platform,
      dest.label,
      dest.connectionStatus,
      dest.source,
      dest.liveViewers === null ? "" : String(dest.liveViewers),
      dest.liveViewers === null ? "unavailable" : "reported",
      dest.peakViewers === null ? "" : String(dest.peakViewers),
      dest.peakViewers === null ? "unavailable" : "reported",
      dest.watchTimeMinutes === null ? "" : String(dest.watchTimeMinutes),
      dest.watchTimeMinutes === null ? "unavailable" : "reported",
      dest.freshnessAt ?? "",
      dest.isStale ? "true" : "false",
      dest.timezone,
      "false",
      report.overlapDisclosure,
    ];
    lines.push(row.map(csvEscapeField).join(","));
  }

  return `${lines.join("\r\n")}\r\n`;
}
