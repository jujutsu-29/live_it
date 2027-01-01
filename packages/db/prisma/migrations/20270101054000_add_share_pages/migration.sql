CREATE TABLE "share_pages" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
  "durationMinutes" INTEGER NOT NULL DEFAULT 60,
  "isPublished" BOOLEAN NOT NULL DEFAULT true,
  "hideBranding" BOOLEAN NOT NULL DEFAULT false,
  "streamUrl" TEXT,
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "share_pages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "share_pages_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "share_pages_slug_key" ON "share_pages"("slug");
CREATE INDEX "share_pages_userId_idx" ON "share_pages"("userId");
CREATE INDEX "share_pages_isPublished_scheduledAt_idx" ON "share_pages"("isPublished", "scheduledAt");

CREATE TABLE "stream_reminders" (
  "id" TEXT NOT NULL,
  "sharePageId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "notifiedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stream_reminders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stream_reminders_sharePageId_fkey" FOREIGN KEY ("sharePageId") REFERENCES "share_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "stream_reminders_sharePageId_email_key" ON "stream_reminders"("sharePageId", "email");
CREATE INDEX "stream_reminders_sharePageId_idx" ON "stream_reminders"("sharePageId");
