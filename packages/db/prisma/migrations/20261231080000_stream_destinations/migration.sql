-- CreateEnum
CREATE TYPE "DestinationPlatform" AS ENUM ('youtube', 'twitch', 'kick', 'facebook', 'linkedin', 'custom_rtmp');

-- CreateTable
CREATE TABLE "stream_destinations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" "DestinationPlatform" NOT NULL,
    "label" TEXT NOT NULL,
    "rtmpUrl" TEXT NOT NULL,
    "encryptedStreamKey" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastConnectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stream_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stream_destinations_userId_idx" ON "stream_destinations"("userId");

-- AddForeignKey
ALTER TABLE "stream_destinations" ADD CONSTRAINT "stream_destinations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
