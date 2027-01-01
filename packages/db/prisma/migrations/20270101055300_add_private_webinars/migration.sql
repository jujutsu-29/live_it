CREATE TABLE "PrivateWebinar" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "slug" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "visibility" TEXT NOT NULL DEFAULT 'invite_only',
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "durationMinutes" INTEGER NOT NULL DEFAULT 60,
  "timezone" TEXT NOT NULL DEFAULT 'UTC',
  "inviteExpiresAt" TIMESTAMP(3) NOT NULL,
  "remindersEnabledDefault" BOOLEAN NOT NULL DEFAULT true,
  "retentionDays" INTEGER NOT NULL DEFAULT 90,
  "privatePlaybackUrl" TEXT,
  "canceledAt" TIMESTAMP(3),
  "cancellationReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "PrivateWebinar_organizerId_scheduledAt_idx" ON "PrivateWebinar"("organizerId", "scheduledAt");

CREATE TABLE "WebinarRegistration" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "webinarId" TEXT NOT NULL REFERENCES "PrivateWebinar"("id") ON DELETE CASCADE,
  "email" TEXT NOT NULL,
  "name" TEXT,
  "status" TEXT NOT NULL DEFAULT 'registered',
  "remindersEnabled" BOOLEAN NOT NULL DEFAULT true,
  "inviteTokenHash" TEXT NOT NULL,
  "activeTokenFingerprint" TEXT,
  "boundSessionFingerprint" TEXT,
  "inviteExpiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "WebinarRegistration_webinarId_email_key" ON "WebinarRegistration"("webinarId", "email");
CREATE INDEX "WebinarRegistration_webinarId_status_idx" ON "WebinarRegistration"("webinarId", "status");

CREATE TABLE "WebinarAttendance" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "webinarId" TEXT NOT NULL REFERENCES "PrivateWebinar"("id") ON DELETE CASCADE,
  "registrationId" TEXT NOT NULL REFERENCES "WebinarRegistration"("id") ON DELETE CASCADE,
  "email" TEXT NOT NULL,
  "name" TEXT,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leftAt" TIMESTAMP(3),
  "durationMinutes" INTEGER NOT NULL DEFAULT 0,
  "sessionFingerprint" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WebinarAttendance_webinarId_joinedAt_idx" ON "WebinarAttendance"("webinarId", "joinedAt");
CREATE INDEX "WebinarAttendance_registrationId_idx" ON "WebinarAttendance"("registrationId");
