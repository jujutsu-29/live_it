import assert from "node:assert/strict";
import test from "node:test";
import {
  FfmpegMetricsParser,
  parseBitrateKbps,
  parseStatusLine,
  parseTimeToSeconds,
  sanitizeDiagnostics,
} from "../dist/telemetry/parser.js";
import {
  StreamTelemetryHub,
  createWatchdogTelemetryHooks,
} from "../dist/telemetry/hub.js";

test("parses classic FFmpeg stderr status line metrics", () => {
  const line =
    "frame=  900 fps= 29.97 q=-1.0 size=   12345kB time=00:01:30.50 bitrate=2450.2kbits/s drop=3 speed=1.00x";
  const parsed = parseStatusLine(line, "2027-01-01T00:00:00.000Z");

  assert.ok(parsed, "expected status line to parse");
  assert.equal(parsed.fps, 29.97);
  assert.equal(parsed.bitrateKbps, 2450.2);
  assert.equal(parsed.speed, 1);
  assert.equal(parsed.droppedFrames, 3);
  assert.equal(parsed.uptimeSec, 90.5);
  assert.equal(parsed.timestamp, "2027-01-01T00:00:00.000Z");
});

test("parses FFmpeg -progress key=value blocks across chunks", () => {
  const parser = new FfmpegMetricsParser();
  const block1 = ["fps=30.0", "bitrate=3.2Mbits/s", "out_time=00:02:15.00"].join("\n");
  const block2 = ["drop_frames=4", "speed=1.01x", "progress=continue"].join("\n");

  assert.equal(parser.pushChunk(block1).length, 0);
  const flushed = parser.pushChunk(block2);
  assert.equal(flushed.length, 1);
  assert.equal(flushed[0].fps, 30);
  assert.equal(flushed[0].bitrateKbps, 3200);
  assert.equal(flushed[0].uptimeSec, 135);
  assert.equal(flushed[0].droppedFrames, 4);
  assert.equal(flushed[0].speed, 1.01);
});

test("sanitizes RTMP stream keys and converts units safely", () => {
  assert.equal(parseTimeToSeconds("01:02:03.25"), 3723.25);
  assert.equal(parseBitrateKbps("1500000bits/s"), 1500);
  assert.equal(parseBitrateKbps("N/A"), null);

  const raw =
    "Failed writing to rtmps://a.rtmps.youtube.com:443/live2/super-secret-stream-key-1234";
  const safe = sanitizeDiagnostics(raw);
  assert.ok(!safe.includes("super-secret-stream-key-1234"));
  assert.ok(safe.includes("[REDACTED]"));
});

test("transitions Healthy -> Degraded -> Reconnecting -> Healthy with exponential backoff", () => {
  const hub = new StreamTelemetryHub({ historyLimit: 10 });
  const events = [];
  const unsubscribe = hub.subscribe("vid-1", (snapshot) => {
    events.push({
      state: snapshot.state,
      reconnectAttempt: snapshot.reconnectAttempt,
      lastBackoffMs: snapshot.lastBackoffMs,
    });
  });

  const hooks = createWatchdogTelemetryHooks("vid-1", "user-1", hub);

  // 1. Healthy baseline
  hooks.onStderr(
    "frame=300 fps=30.0 time=00:00:10.00 bitrate=2500.0kbits/s drop=0 speed=1.00x",
  );
  let snap = hub.getSnapshot("vid-1", "user-1");
  assert.equal(snap?.state, "Healthy");
  assert.equal(snap?.history.length, 1);

  // 2. Degraded interval (low FPS + low bitrate + dropped frames)
  hooks.onStderr(
    "frame=450 fps=12.5 time=00:00:15.00 bitrate=650.0kbits/s drop=12 speed=0.65x",
  );
  snap = hub.getSnapshot("vid-1", "user-1");
  assert.equal(snap?.state, "Degraded");
  assert.equal(snap?.alerts[0]?.kind, "degradation");

  // 3. Transient RTMP drop -> exponential backoff reconnect attempts
  hooks.onReconnecting(1, 3, 2000, "code=1 signal=null uptimeMs=20000");
  snap = hub.getSnapshot("vid-1", "user-1");
  assert.equal(snap?.state, "Reconnecting");
  assert.equal(snap?.reconnectAttempt, 1);
  assert.equal(snap?.lastBackoffMs, 2000);
  assert.equal(snap?.alerts[0]?.kind, "reconnect_attempt");

  hooks.onReconnecting(2, 3, 4000, "code=1 signal=null uptimeMs=22000");
  snap = hub.getSnapshot("vid-1", "user-1");
  assert.equal(snap?.state, "Reconnecting");
  assert.equal(snap?.reconnectAttempt, 2);
  assert.equal(snap?.lastBackoffMs, 4000);

  // 4. Stream recovers to Healthy
  hooks.onStderr(
    "frame=900 fps=30.0 time=00:00:30.00 bitrate=2600.0kbits/s drop=12 speed=1.00x",
  );
  snap = hub.getSnapshot("vid-1", "user-1");
  assert.equal(snap?.state, "Healthy");
  assert.equal(snap?.reconnectAttempt, 0);
  assert.equal(snap?.lastBackoffMs, null);
  assert.equal(snap?.alerts[0]?.kind, "recovered");

  // Verify user isolation
  assert.equal(hub.getSnapshot("vid-1", "other-user"), null);
  assert.equal(hub.listSnapshots("other-user").length, 0);
  assert.equal(hub.listSnapshots("user-1").length, 1);

  unsubscribe();
  assert.deepEqual(
    events.map((e) => e.state),
    ["Healthy", "Degraded", "Reconnecting", "Reconnecting", "Healthy"],
  );
});

test("records unrecoverable failure diagnostics with redacted secrets", () => {
  const hub = new StreamTelemetryHub();
  const hooks = createWatchdogTelemetryHooks("vid-fail", "user-2", hub);

  hooks.onFailed(
    "Early stream exit (<10000ms): stderr=rtmps://a.rtmps.youtube.com:443/live2/my-private-key-999 rejected",
  );

  const snap = hub.getSnapshot("vid-fail", "user-2");
  assert.ok(snap);
  assert.equal(snap.state, "Failed");
  assert.equal(snap.alerts[0]?.kind, "unrecoverable_failure");
  assert.equal(snap.alerts[0]?.severity, "error");
  assert.ok(snap.alerts[0]?.diagnostics?.includes("[REDACTED]"));
  assert.ok(!snap.alerts[0]?.diagnostics?.includes("my-private-key-999"));
});
