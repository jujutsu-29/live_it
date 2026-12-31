# Scheduled YouTube broadcasts

Run `node --test schedule.test.cjs` from the repository root. Tests replace the database and external services with local fixtures.

## Deployment

Apply the Broadcast migrations in sequence, regenerate Prisma and rebuild the database package, web app and worker. Use the same database and STREAM_KEY_ENCRYPTION_KEY on web and worker. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the worker for token refresh alongside the normal S3 and worker configuration. Use a clock-synchronized worker with FFmpeg and enough local space for overlapping downloads. Enable the existing staging or beta flag on the web app.

## Behavior

- Choose a start at least 90 seconds ahead and an end. Daily and weekly series reserve 2 to 52 occurrences in the browser time zone. The transaction rejects overlaps. Cancel a single booking or all pending occurrences. Identical submissions return the original booking, including after cancellation. Use a different start instant to rebook.
- Each new occurrence gets a separate YouTube event and encrypted ingest key. Setup runs asynchronously. Private is the default. Thumbnails are optional JPEG or PNG files up to 2 MB. Series share one settings record. Check YouTube quota before long series. Existing bookings without event settings retain their connected channel key.
- The schedule form accepts ordered video selections and imports saved lists when /api/playlists is available. It snapshots up to 200 IDs. Use compatible codecs and stream layouts suitable for FFmpeg stream copy. Playback loops until the end time. Use the first video in the library for early stop.
- The worker polls every second and preloads up to 60 seconds before the start. It locks the booking about one second before launch. An incomplete download or a busy worker may delay launch. Starts over a minute late are rejected. YouTube processing adds its own latency. The streaming status confirms encoder startup only.
- Check the worker and YouTube Studio before manually reconciling interrupted setup, cleanup, preparation or streaming. A worker crash after a claim can leave a stale status or an orphaned event.

## Authorized staging check

1. Connect a test channel. Schedule two compatible clips, choose Unlisted and supply a test title, description and thumbnail. Verify the watch link, event visibility and metadata in YouTube Studio.
2. Replay the POST and verify one event. Check that overlapping schedules conflict and a later slot is accepted.
3. Observe preparation before start, record encoder launch and first YouTube ingest times, verify clip order and looping, then confirm automatic stop and YouTube completion.
4. Schedule a weekly series. Cancel one occurrence and then the rest. Verify that pending events disappear from YouTube and that no cancelled stream starts.
