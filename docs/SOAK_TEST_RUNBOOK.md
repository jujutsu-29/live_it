# Worker Resilience & 24-Hour Soak Test Runbook

This runbook covers:
1. Running the **$0 local fault-injection test suite** (verifies exponential backoff, early RTMP rejection fail-fast, healthy-run retry reset, graceful stop during backoff, and orphaned temp-file cleanup in < 2 seconds without AWS or YouTube).
2. Optionally running a **24-hour continuous soak test** on Lightsail or a local machine before scaling production traffic.

---

## 1. $0 Local Fault-Injection Test (Run Before Every Release)

No AWS credentials, YouTube stream key, PostgreSQL database, or FFmpeg binary are required.

```bash
# From repo root (live_it/)
pnpm --filter worker build
node apps/worker/scripts/test-watchdog.mjs
```

Expected output: `All 5/5 watchdog fault-injection tests passed ($0 local run).`

What this validates:
- **Early RTMP rejection (< 10s)**: Fails immediately with 0 retries (prevents infinite retry loops on invalid YouTube stream keys) and deletes the temp video file.
- **Unexpected disconnect after healthy run**: Retries up to 3 times with exponential backoff (`2s -> 4s -> 8s` in production) before marking the stream/job `failed` and cleaning up the temp file.
- **Healthy run reset (> 15s)**: Resets consecutive retry count after a sustained healthy period so periodic network blips during a 24/7 stream do not permanently kill the stream.
- **Intentional stop during backoff**: Cancels any pending reconnect timer immediately and cleans up the temp file.
- **Startup orphan cleanup**: Purges leftover files in `~/video_downloads` on worker boot so instance disk never fills up.

---

## 2. Optional 24-Hour Continuous Soak Test

Use this when validating a new Lightsail instance, FFmpeg version, or long-running memory/disk stability.

### Prerequisites
- Built worker (`pnpm --filter worker build`) with `WORKER_TOKEN`, `DATABASE_URL`, `AWS_*`, `STREAM_KEY_ENCRYPTION_KEY`, and `ALGORITHM` configured in `.env`.
- Either:
  - An **Unlisted** YouTube Live stream key (recommended for true end-to-end RTMP validation), **or**
  - A local mock RTMP sink (e.g. `mediamtx` listening on `rtmp://127.0.0.1:1935/live`) for zero-egress local soaking.

### Start the Worker
```bash
NODE_ENV=production node apps/worker/dist/index.js
```

### Trigger a Test Stream
```bash
curl -X POST http://localhost:4000/start-stream \
  -H "Authorization: Bearer $WORKER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"id":"<VIDEO_ID>","userId":"<USER_ID>","streamKey":"<TEST_STREAM_KEY>"}'
```

### Monitor Health, Memory & Disk Every 5 Minutes
```bash
watch -n 300 'curl -s http://localhost:4000/health; echo ""; ls -lh ~/video_downloads'
```

`GET /health` returns:
```json
{
  "ok": true,
  "activeStreams": 1,
  "uptimeSec": 3600,
  "memoryMb": 74.25
}
```

### Optional Mid-Soak Fault Injection
- **Simulated network drop**: Kill the active `ffmpeg` child PID (`kill -9 <ffmpeg_pid>`) after the stream has run > 15s. Verify logs show `Reconnecting attempt 1/3 in 2000ms...` and stream resumes automatically.
- **Graceful worker restart**: Send `SIGTERM` to the Node worker process (`kill -TERM <node_pid>`). Verify active FFmpeg processes are killed, `~/video_downloads` is empty, and PostgreSQL `videos.status` transitions cleanly to `stopped` (no phantom `streaming` rows).

### Pass / Fail Criteria
| Check | Pass Criteria |
| --- | --- |
| RSS Memory (`memoryMb`) | Stable plateau over 24h (no monotonic upward leak > 2x baseline) |
| Disk (`~/video_downloads`) | Only 1 file per active stream; 0 files remaining after stop/shutdown |
| DB Lifecycle | `videos.status` and `video_jobs.status` accurately reflect `streaming` / `stopped` / `failed` |
| Crash Recovery | Restarting worker reconciles any orphaned `streaming` videos to `stopped` and `processing` jobs to `failed` |
