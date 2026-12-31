ALTER TABLE "Broadcast" ADD COLUMN "prepareAt" TIMESTAMPTZ(3);
CREATE INDEX "Broadcast_status_prepareAt_idx" ON "Broadcast"("status","prepareAt");
