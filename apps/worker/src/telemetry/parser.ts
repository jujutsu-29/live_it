import type { StreamMetrics } from "./types.js";

/**
 * Redact stream keys or credentials from ingest URLs before storing diagnostics.
 */
export function sanitizeDiagnostics(raw: string, maxLength = 300): string {
  const redacted = raw
    .replace(/(rtmps?:\/\/[^\s/]+(?::\d+)?\/live2\/)[^\s"'`]+/gi, "$1[REDACTED]")
    .replace(/(rtmps?:\/\/[^\s?]+)\?[^\s"'`]+/gi, "$1?[REDACTED]")
    .replace(/([?&](?:key|token|secret|sig)=)[^&\s"'`]+/gi, "$1[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();

  if (redacted.length <= maxLength) return redacted;
  return `${redacted.slice(0, maxLength - 3)}...`;
}

/**
 * Parse FFmpeg timestamp (HH:MM:SS.xx) into seconds.
 */
export function parseTimeToSeconds(value: string): number | null {
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return Math.round((hours * 3600 + minutes * 60 + seconds) * 100) / 100;
}

/**
 * Parse FFmpeg bitrate string (e.g. "2450.2kbits/s", "3.1Mbits/s", "1500000bits/s") into kbps.
 */
export function parseBitrateKbps(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "n/a") return null;
  const match = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)\s*([kmg]?bits?\/s|kbps)$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  const unit = (match[2] ?? "").toLowerCase();
  if (unit.startsWith("g")) return Math.round(amount * 1_000_000 * 10) / 10;
  if (unit.startsWith("m")) return Math.round(amount * 1_000 * 10) / 10;
  if (unit.startsWith("k")) return Math.round(amount * 10) / 10;
  return Math.round((amount / 1000) * 10) / 10;
}

/**
 * Parse a classic single-line FFmpeg stderr status update.
 * Example:
 * frame=  120 fps= 29.9 q=-1.0 size=    1024kB time=00:00:04.00 bitrate=2097.2kbits/s drop=2 speed=1.00x
 */
export function parseStatusLine(
  line: string,
  timestamp: string = new Date().toISOString(),
): StreamMetrics | null {
  const normalized = line.trim();
  if (!normalized) return null;

  const hasFps = /\bfps=\s*[0-9.]+/i.test(normalized);
  const hasBitrate = /\bbitrate=\s*[0-9.]+\s*[kmg]?bits?\/s/i.test(normalized);
  const hasTime = /\btime=\s*\d+:\d{2}:\d{2}(?:\.\d+)?/i.test(normalized);
  if (!hasFps && !hasBitrate && !hasTime) return null;

  const fpsMatch = normalized.match(/\bfps=\s*([0-9]+(?:\.[0-9]+)?)/i);
  const bitrateMatch = normalized.match(/\bbitrate=\s*([0-9]+(?:\.[0-9]+)?\s*[kmg]?bits?\/s)/i);
  const speedMatch = normalized.match(/\bspeed=\s*([0-9]+(?:\.[0-9]+)?)x/i);
  const dropMatch = normalized.match(/\b(?:drop|drop_frames)=\s*([0-9]+)/i);
  const timeMatch = normalized.match(/\btime=\s*(\d+:\d{2}:\d{2}(?:\.\d+)?)/i);

  const fps = fpsMatch ? Number(fpsMatch[1]) : 0;
  const bitrateKbps = bitrateMatch ? (parseBitrateKbps(bitrateMatch[1] ?? "") ?? 0) : 0;
  const speed = speedMatch ? Number(speedMatch[1]) : 0;
  const droppedFrames = dropMatch ? Number(dropMatch[1]) : 0;
  const uptimeSec = timeMatch ? (parseTimeToSeconds(timeMatch[1] ?? "") ?? 0) : 0;

  return {
    fps: Number.isFinite(fps) ? fps : 0,
    bitrateKbps: Number.isFinite(bitrateKbps) ? bitrateKbps : 0,
    speed: Number.isFinite(speed) ? speed : 0,
    droppedFrames: Number.isFinite(droppedFrames) ? droppedFrames : 0,
    uptimeSec: Number.isFinite(uptimeSec) ? uptimeSec : 0,
    timestamp,
  };
}

/**
 * Stateful parser supporting both FFmpeg `-progress` key=value blocks
 * and classic single-line stderr status updates.
 */
export class FfmpegMetricsParser {
  private pending: Partial<StreamMetrics> = {};
  private hasPending = false;

  public pushChunk(chunk: string, timestamp?: string): StreamMetrics[] {
    const results: StreamMetrics[] = [];
    const lines = chunk.split(/[\r\n]+/);
    for (const rawLine of lines) {
      const parsed = this.pushLine(rawLine, timestamp);
      if (parsed) results.push(parsed);
    }
    return results;
  }

  public pushLine(
    rawLine: string,
    timestamp: string = new Date().toISOString(),
  ): StreamMetrics | null {
    const line = rawLine.trim();
    if (!line) return null;

    // Classic status line contains multiple space-separated metrics on one line.
    if (line.includes(" ") && (line.includes("fps=") || line.includes("bitrate="))) {
      return parseStatusLine(line, timestamp);
    }

    // `-progress` key=value line.
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) return null;

    const key = line.slice(0, eqIndex).trim().toLowerCase();
    const val = line.slice(eqIndex + 1).trim();

    switch (key) {
      case "fps": {
        const num = Number(val);
        if (Number.isFinite(num)) {
          this.pending.fps = num;
          this.hasPending = true;
        }
        return null;
      }
      case "bitrate": {
        const kbps = parseBitrateKbps(val);
        if (kbps !== null) {
          this.pending.bitrateKbps = kbps;
          this.hasPending = true;
        }
        return null;
      }
      case "speed": {
        const match = val.match(/^([0-9]+(?:\.[0-9]+)?)x?$/i);
        if (match) {
          const num = Number(match[1]);
          if (Number.isFinite(num)) {
            this.pending.speed = num;
            this.hasPending = true;
          }
        }
        return null;
      }
      case "drop_frames":
      case "drop": {
        const num = Number(val);
        if (Number.isFinite(num)) {
          this.pending.droppedFrames = Math.max(0, Math.floor(num));
          this.hasPending = true;
        }
        return null;
      }
      case "out_time": {
        const sec = parseTimeToSeconds(val);
        if (sec !== null) {
          this.pending.uptimeSec = sec;
          this.hasPending = true;
        }
        return null;
      }
      case "out_time_ms":
      case "out_time_us": {
        const rawUs = Number(val);
        if (Number.isFinite(rawUs) && rawUs >= 0) {
          this.pending.uptimeSec = Math.round((rawUs / 1_000_000) * 100) / 100;
          this.hasPending = true;
        }
        return null;
      }
      case "progress": {
        if (!this.hasPending) return null;
        const snapshot: StreamMetrics = {
          fps: this.pending.fps ?? 0,
          bitrateKbps: this.pending.bitrateKbps ?? 0,
          speed: this.pending.speed ?? 0,
          droppedFrames: this.pending.droppedFrames ?? 0,
          uptimeSec: this.pending.uptimeSec ?? 0,
          timestamp,
        };
        this.pending = {};
        this.hasPending = false;
        return snapshot;
      }
      default:
        return null;
    }
  }

  public reset(): void {
    this.pending = {};
    this.hasPending = false;
  }
}
