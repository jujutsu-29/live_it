CREATE TABLE "EventSettings" (
"id" TEXT PRIMARY KEY,
"title" TEXT NOT NULL,
"description" TEXT NOT NULL,
"privacy" TEXT NOT NULL,
"thumbnail" TEXT
);
ALTER TABLE "Broadcast" ADD COLUMN "settingsId" TEXT REFERENCES "EventSettings"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD COLUMN "youtubeId" TEXT,
ADD COLUMN "eventKey" TEXT,
ADD COLUMN "eventState" TEXT;
CREATE INDEX "Broadcast_eventState_startsAt_idx" ON "Broadcast"("eventState","startsAt");
