CREATE TABLE "video_transcripts" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "videoId" TEXT NOT NULL UNIQUE REFERENCES "videos"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "language" TEXT NOT NULL DEFAULT 'en',
  "source" TEXT NOT NULL DEFAULT 'generated',
  "segments" JSONB NOT NULL,
  "fullText" TEXT NOT NULL,
  "durationSec" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "video_transcripts_userId_updatedAt_idx" ON "video_transcripts"("userId", "updatedAt");

CREATE TABLE "highlight_clips" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "videoId" TEXT NOT NULL REFERENCES "videos"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "title" TEXT NOT NULL,
  "startSec" DOUBLE PRECISION NOT NULL,
  "endSec" DOUBLE PRECISION NOT NULL,
  "durationSec" DOUBLE PRECISION NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "aspectRatio" TEXT NOT NULL DEFAULT '9:16',
  "width" INTEGER NOT NULL DEFAULT 1080,
  "height" INTEGER NOT NULL DEFAULT 1920,
  "burnCaptions" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "outputKey" TEXT,
  "outputUrl" TEXT,
  "reason" TEXT,
  "transcriptSnippet" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "highlight_clips_videoId_createdAt_idx" ON "highlight_clips"("videoId", "createdAt");
CREATE INDEX "highlight_clips_userId_status_idx" ON "highlight_clips"("userId", "status");
