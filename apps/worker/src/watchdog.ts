import { ChildProcess } from "child_process";
import fs from "fs";
import path from "path";

export type SpawnProcessFn = () => ChildProcess;

export interface WatchdogOptions {
  id: string;
  inputFile: string;
  spawnProcess: SpawnProcessFn;
  /** Exits faster than this (ms) are treated as immediate/config failures (e.g. invalid RTMP key) and NOT retried. Default: 10_000. */
  earlyFailureMs?: number;
  /** Running at least this long (ms) resets consecutive retry count so long-running streams recover from periodic blips. Default: 15_000. */
  healthyThresholdMs?: number;
  /** Maximum consecutive reconnect attempts before failing permanently. Default: 3. */
  maxRetries?: number;
  /** Base backoff delay in ms; attempt k waits baseBackoffMs * 2^(k-1). Default: 2_000. */
  baseBackoffMs?: number;
  /** Delay before unlinking temp file after SIGKILL so OS releases the file handle. Default: 250. */
  cleanupDelayMs?: number;
  onReconnecting?: (attempt: number, maxRetries: number, delayMs: number, reason: string) => void;
  onFailed?: (reason: string) => void | Promise<void>;
  onStopped?: () => void | Promise<void>;
  onStderr?: (line: string) => void;
}

export function cleanupFileSafe(filePath: string): boolean {
  if (!filePath) return false;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      console.log(`🧹 Deleted temp file: ${filePath}`);
      return true;
    }
    return false;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return false;
    console.error(`Cleanup error for ${filePath}:`, err);
    return false;
  }
}

export function cleanupOrphanedDownloads(
  downloadDir: string,
  activeFilePaths: Set<string> = new Set()
): number {
  if (!downloadDir || !fs.existsSync(downloadDir)) {
    return 0;
  }

  let removedCount = 0;
  try {
    const entries = fs.readdirSync(downloadDir, { withFileTypes: true });
    const normalizedActive = new Set(
      Array.from(activeFilePaths).map((p) => path.resolve(p))
    );

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.resolve(downloadDir, entry.name);
      if (normalizedActive.has(fullPath)) continue;
      if (cleanupFileSafe(fullPath)) {
        removedCount++;
      }
    }
  } catch (err) {
    console.error(`Failed to scan download directory ${downloadDir}:`, err);
  }

  if (removedCount > 0) {
    console.log(`🧹 Cleaned ${removedCount} orphaned file(s) from ${downloadDir}`);
  }
  return removedCount;
}

export class StreamWatchdog {
  public readonly id: string;
  public readonly inputFile: string;

  private readonly spawnProcess: SpawnProcessFn;
  private readonly earlyFailureMs: number;
  private readonly healthyThresholdMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly cleanupDelayMs: number;
  private readonly onReconnecting?: WatchdogOptions["onReconnecting"];
  private readonly onFailed?: WatchdogOptions["onFailed"];
  private readonly onStopped?: WatchdogOptions["onStopped"];
  private readonly onStderr?: WatchdogOptions["onStderr"];

  private currentProcess: ChildProcess | null = null;
  private processStartedAt = 0;
  private consecutiveRetries = 0;
  private intentionalStop = false;
  private finished = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private killTimer: NodeJS.Timeout | null = null;
  private lastStderr = "";

  constructor(options: WatchdogOptions) {
    this.id = options.id;
    this.inputFile = options.inputFile;
    this.spawnProcess = options.spawnProcess;
    this.earlyFailureMs = options.earlyFailureMs ?? 10_000;
    this.healthyThresholdMs = options.healthyThresholdMs ?? 15_000;
    this.maxRetries = options.maxRetries ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 2_000;
    this.cleanupDelayMs = options.cleanupDelayMs ?? 250;
    this.onReconnecting = options.onReconnecting;
    this.onFailed = options.onFailed;
    this.onStopped = options.onStopped;
    this.onStderr = options.onStderr;
  }

  public start(): void {
    if (this.finished || this.intentionalStop) return;
    this.spawnAttempt();
  }

  public get isRunning(): boolean {
    return !this.finished;
  }

  public get retryCount(): number {
    return this.consecutiveRetries;
  }

  private spawnAttempt(): void {
    if (this.finished || this.intentionalStop) return;

    this.processStartedAt = Date.now();
    this.lastStderr = "";

    let child: ChildProcess;
    try {
      child = this.spawnProcess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      void this.finishFailed(`Failed to spawn stream process: ${msg}`);
      return;
    }

    this.currentProcess = child;

    child.stderr?.on("data", (data: Buffer | string) => {
      const text = data.toString().trim();
      if (!text) return;
      this.lastStderr = text.slice(-500);
      if (this.onStderr) {
        this.onStderr(text);
      } else {
        console.error(`[FFmpeg ${this.id}] ${text}`);
      }
    });

    child.on("error", (err: Error) => {
      if (this.currentProcess !== child) return;
      this.currentProcess = null;
      if (this.intentionalStop) {
        void this.finishStopped();
        return;
      }
      void this.finishFailed(`Process spawn error: ${err.message}`);
    });

    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      if (this.currentProcess !== child) return;
      this.currentProcess = null;
      if (this.killTimer) {
        clearTimeout(this.killTimer);
        this.killTimer = null;
      }

      if (this.intentionalStop) {
        void this.finishStopped();
        return;
      }

      const uptimeMs = Date.now() - this.processStartedAt;
      const exitDesc = `code=${code ?? "null"} signal=${signal ?? "null"} uptimeMs=${uptimeMs}`;
      const detail = this.lastStderr ? `${exitDesc} stderr=${this.lastStderr}` : exitDesc;

      // Early exit (e.g. invalid RTMP stream key / auth rejection) -> fail fast, do NOT retry.
      if (uptimeMs < this.earlyFailureMs) {
        void this.finishFailed(`Early stream exit (<${this.earlyFailureMs}ms): ${detail}`);
        return;
      }

      // Stream was healthy long enough -> reset consecutive retries so transient blips recover.
      if (uptimeMs >= this.healthyThresholdMs) {
        this.consecutiveRetries = 0;
      }

      if (this.consecutiveRetries >= this.maxRetries) {
        void this.finishFailed(
          `Exhausted ${this.maxRetries} reconnect attempts: ${detail}`
        );
        return;
      }

      this.consecutiveRetries += 1;
      const delayMs = this.baseBackoffMs * Math.pow(2, this.consecutiveRetries - 1);

      if (this.onReconnecting) {
        this.onReconnecting(this.consecutiveRetries, this.maxRetries, delayMs, exitDesc);
      } else {
        console.warn(
          `🔄 Stream ${this.id} disconnected (${exitDesc}). Reconnecting attempt ${this.consecutiveRetries}/${this.maxRetries} in ${delayMs}ms...`
        );
      }

      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.spawnAttempt();
      }, delayMs);
    });
  }

  public async stop(): Promise<void> {
    if (this.finished) return;
    this.intentionalStop = true;

    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const child = this.currentProcess;
    if (!child) {
      await this.finishStopped();
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      child.once("close", done);
      child.once("error", done);

      try {
        child.kill("SIGTERM");
      } catch {
        // Process may already be gone
      }

      this.killTimer = setTimeout(() => {
        this.killTimer = null;
        try {
          if (!child.killed) {
            child.kill("SIGKILL");
          }
        } catch {
          // Ignore if already exited
        }
        // Fallback resolve in case close event never fires on a dead handle
        setTimeout(done, 200);
      }, 1_500);
    });

    await this.finishStopped();
  }

  private async cleanupTempFile(): Promise<void> {
    if (!this.inputFile) return;
    if (cleanupFileSafe(this.inputFile)) return;
    if (this.cleanupDelayMs > 0 && fs.existsSync(this.inputFile)) {
      await new Promise((r) => setTimeout(r, this.cleanupDelayMs));
      cleanupFileSafe(this.inputFile);
    }
  }

  private async finishFailed(reason: string): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    await this.cleanupTempFile();
    if (this.onFailed) {
      await this.onFailed(reason);
    }
  }

  private async finishStopped(): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    this.clearTimers();
    await this.cleanupTempFile();
    if (this.onStopped) {
      await this.onStopped();
    }
  }

  private clearTimers(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.killTimer) {
      clearTimeout(this.killTimer);
      this.killTimer = null;
    }
  }
}
