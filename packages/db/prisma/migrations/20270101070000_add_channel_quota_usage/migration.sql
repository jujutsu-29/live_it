CREATE TABLE "channel_quota_usage" (
  "id" TEXT NOT NULL,
  "quotaKey" TEXT NOT NULL,
  "keyType" TEXT NOT NULL,
  "freeMinutesUsed" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "paidMinutesUsed" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "estimatedGbUsed" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "lastUserId" TEXT,
  "lastStreamedAt" TIMESTAMP(3),
  "lastNotifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "channel_quota_usage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "channel_quota_usage_quotaKey_key" ON "channel_quota_usage"("quotaKey");
CREATE INDEX "channel_quota_usage_keyType_updatedAt_idx" ON "channel_quota_usage"("keyType", "updatedAt");
CREATE INDEX "channel_quota_usage_lastUserId_idx" ON "channel_quota_usage"("lastUserId");

CREATE TABLE "monthly_transfer_usage" (
  "id" TEXT NOT NULL,
  "monthKey" TEXT NOT NULL,
  "estimatedGbUsed" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "alertSent80At" TIMESTAMP(3),
  "alertSent100At" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "monthly_transfer_usage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "monthly_transfer_usage_monthKey_key" ON "monthly_transfer_usage"("monthKey");
