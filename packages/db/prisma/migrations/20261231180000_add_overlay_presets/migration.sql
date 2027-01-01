CREATE TABLE "overlay_presets" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "overlay_presets_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "overlay_presets_userId_idx" ON "overlay_presets"("userId");

ALTER TABLE "overlay_presets" ADD CONSTRAINT "overlay_presets_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
