export type WebinarVisibility = "invite_only";

export type WebinarStatus = "scheduled" | "live" | "ended" | "canceled";

export type RegistrationStatus = "registered" | "revoked";

export const DEFAULT_ATTENDANCE_RETENTION_DAYS = 90;
export const MIN_ATTENDANCE_RETENTION_DAYS = 1;
export const MAX_ATTENDANCE_RETENTION_DAYS = 3650;

export interface PrivateWebinarRecord {
  id: string;
  organizerId: string;
  slug: string;
  title: string;
  description: string | null;
  visibility: WebinarVisibility;
  status: WebinarStatus;
  scheduledAt: Date;
  durationMinutes: number;
  timezone: string;
  inviteExpiresAt: Date;
  remindersEnabledDefault: boolean;
  retentionDays: number;
  privatePlaybackUrl: string | null;
  canceledAt: Date | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PrivateWebinarDTO {
  id: string;
  organizerId: string;
  slug: string;
  title: string;
  description: string;
  visibility: WebinarVisibility;
  status: WebinarStatus;
  scheduledAt: string;
  formattedScheduledAt: string;
  durationMinutes: number;
  timezone: string;
  inviteExpiresAt: string;
  remindersEnabledDefault: boolean;
  retentionDays: number;
  privatePlaybackUrl: string | null;
  canceledAt: string | null;
  cancellationReason: string | null;
  registrationCount: number;
  revokedCount: number;
  attendanceCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WebinarRegistrationRecord {
  id: string;
  webinarId: string;
  email: string;
  name: string | null;
  status: RegistrationStatus;
  remindersEnabled: boolean;
  inviteTokenHash: string;
  activeTokenFingerprint: string | null;
  boundSessionFingerprint: string | null;
  inviteExpiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WebinarRegistrationDTO {
  id: string;
  webinarId: string;
  email: string;
  name: string;
  status: RegistrationStatus;
  remindersEnabled: boolean;
  inviteExpiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebinarAttendanceRecord {
  id: string;
  webinarId: string;
  registrationId: string;
  email: string;
  name: string | null;
  joinedAt: Date;
  leftAt: Date | null;
  durationMinutes: number;
  sessionFingerprint: string;
  createdAt: Date;
}

export interface WebinarAttendanceDTO {
  id: string;
  webinarId: string;
  registrationId: string;
  email: string;
  name: string;
  joinedAt: string;
  leftAt: string | null;
  durationMinutes: number;
  createdAt: string;
}

export interface WebinarAttendanceReport {
  webinarId: string;
  webinarTitle: string;
  organizerId: string;
  visibility: WebinarVisibility;
  timezone: string;
  retentionDays: number;
  retentionCutoffAt: string;
  generatedAt: string;
  totalRegistered: number;
  totalRevoked: number;
  totalAttended: number;
  averageDurationMinutes: number;
  records: WebinarAttendanceDTO[];
}

export interface CancellationNotice {
  webinarId: string;
  webinarTitle: string;
  organizerId: string;
  timezone: string;
  originalScheduledAt: string;
  formattedOriginalStart: string;
  canceledAt: string;
  reason: string;
  subject: string;
  bodyText: string;
  icsMethod: "CANCEL";
  recipients: Array<{
    registrationId: string;
    email: string;
    name: string;
  }>;
}

export interface WebinarAccessTokenPayload {
  webinarId: string;
  registrationId: string;
  email: string;
  sessionFingerprint: string;
  issuedAt: number;
  expiresAt: number;
}

export interface SignedWebinarAccessToken {
  token: string;
  tokenFingerprint: string;
  payload: WebinarAccessTokenPayload;
}

export type PlaybackDenialCode =
  | "WEBINAR_NOT_FOUND"
  | "INVALID_VISIBILITY"
  | "WEBINAR_CANCELED"
  | "INVALID_TOKEN"
  | "WEBINAR_MISMATCH"
  | "INVITE_EXPIRED"
  | "NOT_REGISTERED"
  | "REGISTRANT_MISMATCH"
  | "ATTENDEE_REVOKED"
  | "LINK_SHARING_DETECTED";

export interface PlaybackAuthorizationInput {
  webinar: PrivateWebinarRecord | null;
  registration: WebinarRegistrationRecord | null;
  token: string;
  sessionFingerprint: string;
  secret: string;
  now?: Date;
}

export type PlaybackAuthorizationResult =
  | {
      allowed: true;
      webinarId: string;
      registrationId: string;
      email: string;
      playbackUrl: string | null;
      expiresAt: string;
    }
  | {
      allowed: false;
      code: PlaybackDenialCode;
      reason: string;
    };

export interface PurgeExpiredResult<T> {
  kept: T[];
  purged: T[];
  cutoffAt: Date;
  retentionDays: number;
}

// ---------------------------------------------------------------------------
// Typed Prisma delegate adapters (safe before Prisma migration runs)
// ---------------------------------------------------------------------------

export interface PrivateWebinarDelegate {
  findMany(args: {
    where: { organizerId?: string; status?: WebinarStatus };
    orderBy?: { scheduledAt?: "desc" | "asc"; createdAt?: "desc" | "asc" };
  }): Promise<PrivateWebinarRecord[]>;
  findUnique(args: {
    where: { id?: string; slug?: string };
  }): Promise<PrivateWebinarRecord | null>;
  findFirst(args: {
    where: { id?: string; organizerId?: string; slug?: string };
  }): Promise<PrivateWebinarRecord | null>;
  create(args: {
    data: {
      organizerId: string;
      slug: string;
      title: string;
      description: string | null;
      visibility: WebinarVisibility;
      status: WebinarStatus;
      scheduledAt: Date;
      durationMinutes: number;
      timezone: string;
      inviteExpiresAt: Date;
      remindersEnabledDefault: boolean;
      retentionDays: number;
      privatePlaybackUrl: string | null;
    };
  }): Promise<PrivateWebinarRecord>;
  update(args: {
    where: { id: string };
    data: {
      title?: string;
      description?: string | null;
      status?: WebinarStatus;
      scheduledAt?: Date;
      durationMinutes?: number;
      timezone?: string;
      inviteExpiresAt?: Date;
      remindersEnabledDefault?: boolean;
      retentionDays?: number;
      privatePlaybackUrl?: string | null;
      canceledAt?: Date | null;
      cancellationReason?: string | null;
    };
  }): Promise<PrivateWebinarRecord>;
  deleteMany(args: {
    where: { id: string; organizerId: string };
  }): Promise<{ count: number }>;
}

export interface WebinarRegistrationDelegate {
  findMany(args: {
    where: { webinarId: string; status?: RegistrationStatus };
    orderBy?: { createdAt?: "desc" | "asc" };
  }): Promise<WebinarRegistrationRecord[]>;
  findFirst(args: {
    where: { id?: string; webinarId: string; email?: string; status?: RegistrationStatus };
  }): Promise<WebinarRegistrationRecord | null>;
  create(args: {
    data: {
      webinarId: string;
      email: string;
      name: string | null;
      status: RegistrationStatus;
      remindersEnabled: boolean;
      inviteTokenHash: string;
      activeTokenFingerprint: string | null;
      boundSessionFingerprint: string | null;
      inviteExpiresAt: Date;
    };
  }): Promise<WebinarRegistrationRecord>;
  update(args: {
    where: { id: string };
    data: {
      status?: RegistrationStatus;
      remindersEnabled?: boolean;
      activeTokenFingerprint?: string | null;
      boundSessionFingerprint?: string | null;
      revokedAt?: Date | null;
    };
  }): Promise<WebinarRegistrationRecord>;
  count(args: {
    where: { webinarId: string; status?: RegistrationStatus };
  }): Promise<number>;
}

export interface WebinarAttendanceDelegate {
  findMany(args: {
    where: { webinarId: string };
    orderBy?: { joinedAt?: "desc" | "asc" };
  }): Promise<WebinarAttendanceRecord[]>;
  create(args: {
    data: {
      webinarId: string;
      registrationId: string;
      email: string;
      name: string | null;
      joinedAt: Date;
      leftAt: Date | null;
      durationMinutes: number;
      sessionFingerprint: string;
    };
  }): Promise<WebinarAttendanceRecord>;
  count(args: {
    where: { webinarId: string };
  }): Promise<number>;
  deleteMany(args: {
    where: {
      webinarId?: string;
      joinedAt?: { lt: Date };
    };
  }): Promise<{ count: number }>;
}

export function getPrivateWebinarDelegate(client: unknown): PrivateWebinarDelegate | null {
  const c = client as { privateWebinar?: PrivateWebinarDelegate } | null | undefined;
  return c?.privateWebinar ?? null;
}

export function getWebinarRegistrationDelegate(client: unknown): WebinarRegistrationDelegate | null {
  const c = client as { webinarRegistration?: WebinarRegistrationDelegate } | null | undefined;
  return c?.webinarRegistration ?? null;
}

export function getWebinarAttendanceDelegate(client: unknown): WebinarAttendanceDelegate | null {
  const c = client as { webinarAttendance?: WebinarAttendanceDelegate } | null | undefined;
  return c?.webinarAttendance ?? null;
}
