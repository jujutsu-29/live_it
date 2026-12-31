CREATE TABLE "Broadcast" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "videoId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "pendingOwner" TEXT,
  CHECK (("status" = 'scheduled' AND "pendingOwner" IS NOT DISTINCT FROM "userId")
      OR ("status" <> 'scheduled' AND "pendingOwner" IS NULL))
);
CREATE UNIQUE INDEX "Broadcast_pendingOwner_key" ON "Broadcast" ("pendingOwner");
CREATE UNIQUE INDEX "Broadcast_userId_startsAt_key" ON "Broadcast" ("userId", "startsAt");
CREATE INDEX "Broadcast_status_startsAt_idx" ON "Broadcast" ("status", "startsAt");
