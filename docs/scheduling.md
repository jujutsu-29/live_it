# Scheduled YouTube broadcasts

Run `node --test schedule.test.cjs` from the repo root for isolated API and worker tests.

## Staging verification

1. Apply the Broadcast migration, regenerate Prisma and rebuild the database package, web app and worker. Use the same staging database and STREAM_KEY_ENCRYPTION_KEY on the web app and worker. The worker starts polling when its normal configuration and that key are present. Enable the existing staging or beta flag on the web app.
2. Use an authorized test creator and confirm in YouTube Studio that the connected stream key routes to an unlisted test broadcast. The scheduler does not change YouTube privacy settings.
3. Upload a short compatible video. Select it and the connected channel in Schedule. Choose a time two minutes ahead and compare the local and UTC displays. Save the confirmation ID and reload.
4. Replay the identical POST while signed in. Verify the same ID, one scheduled row and a conflict on a different time. Confirm no early ingest.
5. At the due time the worker polls within five seconds and begins downloading. Ingest depends on download and encoder startup time. Verify audio and video in YouTube Studio, record the first ingest time and stop the loop in the video library. The streaming status only confirms encoder startup.
6. Schedule another time, cancel it and replay the same POST. Verify the cancelled status survives refresh and that no ingest starts after the due time. Use a fresh time for a new booking.

The beta allows one pending booking per creator. Workers mark bookings over a minute late as failed to avoid unexpected broadcasts after downtime. If a worker crashes after claiming a booking, check the encoder and YouTube Studio before manually reconciling its status.
