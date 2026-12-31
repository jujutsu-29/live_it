#!/usr/bin/env node
/**
 * $0 Local Fault-Injection Test for StreamWatchdog & Temp File Cleanup.
 * Runs entirely locally without AWS, YouTube, PostgreSQL, or FFmpeg.
 *
 * Prerequisites: build worker first (`pnpm --filter worker build`).
 * Run: `node apps/worker/scripts/test-watchdog.mjs`
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distWatchdogPath = path.resolve(__dirname, "../dist/watchdog.js");

if (!fs.existsSync(distWatchdogPath)) {
  console.error(
    `Missing compiled watchdog module at ${distWatchdogPath}. Run "pnpm --filter worker build" first.`
  );
  process.exit(1);
}

const { StreamWatchdog, cleanupOrphanedDownloads } = await import(
  `file:///${distWatchdogPath.replace(/\\/g, "/")}`
);

class FakeChildProcess extends EventEmitter {
  constructor() {
    super();
    this.stderr = new EventEmitter();
    this.killed = false;
  }

  kill(signal = "SIGTERM") {
    if (this.killed) return true;
    this.killed = true;
    setTimeout(() => {
      this.emit("close", null, signal);
    }, 5);
    return true;
  }

  crash(code = 1, stderrText = "") {
    if (stderrText) {
      this.stderr.emit("data", Buffer.from(stderrText));
    }
    this.emit("close", code, null);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createTempFile(dir, name) {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, "fake-video-bytes");
  return filePath;
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "liveit-watchdog-test-"));
let passed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

try {
  // 1. Early failure (< earlyFailureMs) must fail fast with 0 retries and clean up temp file
  await runTest("1. Early RTMP rejection fails fast with 0 retries & cleans up temp file", async () => {
    const tempFile = createTempFile(tmpRoot, "early-fail.mp4");
    let spawnCount = 0;
    let reconnectCount = 0;
    let failedReason = null;

    const watchdog = new StreamWatchdog({
      id: "vid-early",
      inputFile: tempFile,
      earlyFailureMs: 150,
      healthyThresholdMs: 250,
      maxRetries: 3,
      baseBackoffMs: 40,
      cleanupDelayMs: 10,
      spawnProcess: () => {
        spawnCount++;
        const proc = new FakeChildProcess();
        setTimeout(() => proc.crash(1, "rtmp://a.rtmp.youtube.com/live2: Invalid stream key"), 20);
        return proc;
      },
      onReconnecting: () => {
        reconnectCount++;
      },
      onFailed: (reason) => {
        failedReason = reason;
      },
      onStderr: () => {},
    });

    watchdog.start();
    await sleep(120);

    assert.equal(spawnCount, 1, "should spawn only once");
    assert.equal(reconnectCount, 0, "should not retry on early failure");
    assert.ok(failedReason && failedReason.includes("Early stream exit"), "should report early exit");
    assert.equal(fs.existsSync(tempFile), false, "temp file should be deleted on failure");
  });

  // 2. Unexpected disconnect after healthy run -> exponential backoff up to maxRetries then fail
  await runTest("2. Exponential backoff retries up to maxRetries then fails & cleans up temp file", async () => {
    const tempFile = createTempFile(tmpRoot, "backoff-exhaust.mp4");
    let spawnCount = 0;
    const delays = [];
    let failedReason = null;

    const watchdog = new StreamWatchdog({
      id: "vid-backoff",
      inputFile: tempFile,
      earlyFailureMs: 40,
      healthyThresholdMs: 200,
      maxRetries: 3,
      baseBackoffMs: 30,
      cleanupDelayMs: 10,
      spawnProcess: () => {
        spawnCount++;
        const proc = new FakeChildProcess();
        // Run 60ms (> earlyFailureMs 40ms, < healthyThresholdMs 200ms) so retries accumulate
        setTimeout(() => proc.crash(1, "Connection reset by peer"), 60);
        return proc;
      },
      onReconnecting: (_attempt, _max, delayMs) => {
        delays.push(delayMs);
      },
      onFailed: (reason) => {
        failedReason = reason;
      },
      onStderr: () => {},
    });

    watchdog.start();
    // Total: 4 runs * 60ms + backoffs (30 + 60 + 120) = 450ms; wait 750ms
    await sleep(750);

    assert.equal(spawnCount, 4, "1 initial + 3 retries = 4 spawns");
    assert.deepEqual(delays, [30, 60, 120], "backoff delays should double exponentially");
    assert.ok(failedReason && failedReason.includes("Exhausted 3 reconnect attempts"));
    assert.equal(fs.existsSync(tempFile), false, "temp file should be deleted after retry exhaustion");
  });

  // 3. Healthy run resets retry counter, then intentional stop cleans up
  await runTest("3. Healthy run resets retry counter & intentional stop cleans up", async () => {
    const tempFile = createTempFile(tmpRoot, "healthy-reset.mp4");
    let spawnCount = 0;
    const attempts = [];
    let stoppedCalled = false;
    let failedCalled = false;
    let activeProc = null;

    const watchdog = new StreamWatchdog({
      id: "vid-healthy",
      inputFile: tempFile,
      earlyFailureMs: 30,
      healthyThresholdMs: 60,
      maxRetries: 2,
      baseBackoffMs: 20,
      cleanupDelayMs: 10,
      spawnProcess: () => {
        spawnCount++;
        const proc = new FakeChildProcess();
        activeProc = proc;
        return proc;
      },
      onReconnecting: (attempt) => {
        attempts.push(attempt);
      },
      onStopped: () => {
        stoppedCalled = true;
      },
      onFailed: () => {
        failedCalled = true;
      },
      onStderr: () => {},
    });

    watchdog.start();
    // Crash #1 after healthy threshold
    await sleep(80);
    activeProc.crash(1, "blip 1");
    await sleep(50);

    // Crash #2 after healthy threshold (retry counter should have reset to 1 again)
    await sleep(80);
    activeProc.crash(1, "blip 2");
    await sleep(50);

    // Crash #3 after healthy threshold (still recovers because healthy run reset counter!)
    await sleep(80);
    activeProc.crash(1, "blip 3");
    await sleep(50);

    assert.equal(spawnCount, 4, "should have spawned 4 times across 3 healthy-reset blips");
    assert.deepEqual(attempts, [1, 1, 1], "each post-healthy blip should reset attempt to 1");
    assert.equal(failedCalled, false, "should not have failed");

    await watchdog.stop();
    assert.equal(stoppedCalled, true, "onStopped should be invoked on intentional stop");
    assert.equal(fs.existsSync(tempFile), false, "temp file should be deleted on intentional stop");
  });

  // 4. Intentional stop during backoff cancels pending retry timer
  await runTest("4. Intentional stop during backoff wait cancels reconnect & cleans up", async () => {
    const tempFile = createTempFile(tmpRoot, "stop-during-backoff.mp4");
    let spawnCount = 0;
    let stoppedCalled = false;
    let activeProc = null;

    const watchdog = new StreamWatchdog({
      id: "vid-stop-backoff",
      inputFile: tempFile,
      earlyFailureMs: 30,
      healthyThresholdMs: 50,
      maxRetries: 3,
      baseBackoffMs: 250,
      cleanupDelayMs: 10,
      spawnProcess: () => {
        spawnCount++;
        const proc = new FakeChildProcess();
        activeProc = proc;
        return proc;
      },
      onReconnecting: () => {},
      onStopped: () => {
        stoppedCalled = true;
      },
      onStderr: () => {},
    });

    watchdog.start();
    await sleep(70);
    activeProc.crash(1, "disconnect before stop");
    await sleep(30); // now sitting in 250ms backoff timer

    await watchdog.stop();
    await sleep(300); // wait past the original 250ms backoff window

    assert.equal(spawnCount, 1, "cancelled backoff must not trigger a second spawn");
    assert.equal(stoppedCalled, true, "onStopped should be invoked");
    assert.equal(fs.existsSync(tempFile), false, "temp file should be deleted");
  });

  // 5. Startup orphaned temp file cleanup preserves active files and removes orphans
  await runTest("5. Startup orphaned download cleanup removes stale files & preserves active files", async () => {
    const downloadDir = path.join(tmpRoot, "video_downloads");
    fs.mkdirSync(downloadDir, { recursive: true });
    const orphan1 = createTempFile(downloadDir, "orphan-1.mp4");
    const orphan2 = createTempFile(downloadDir, "orphan-2.mp4");
    const activeFile = createTempFile(downloadDir, "active.mp4");

    const removed = cleanupOrphanedDownloads(downloadDir, new Set([activeFile]));

    assert.equal(removed, 2, "should remove exactly 2 orphaned files");
    assert.equal(fs.existsSync(orphan1), false);
    assert.equal(fs.existsSync(orphan2), false);
    assert.equal(fs.existsSync(activeFile), true, "active file must be preserved");
  });
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

if (process.exitCode && process.exitCode !== 0) {
  console.error(`\nWatchdog fault-injection suite failed (${passed}/5 passed).`);
  process.exit(process.exitCode);
} else {
  console.log(`\nAll ${passed}/5 watchdog fault-injection tests passed ($0 local run).`);
}
