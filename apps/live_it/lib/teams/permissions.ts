import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import type {
  WorkspaceAction,
  WorkspaceAuditLogDTO,
  WorkspaceAuditLogRecord,
  WorkspaceInviteDTO,
  WorkspaceInviteRecord,
  WorkspaceMemberDTO,
  WorkspaceMemberRecord,
  WorkspaceResource,
  WorkspaceRole,
} from "./types"

// ---------------------------------------------------------------------------
// Documented RBAC Permission Matrix
// ---------------------------------------------------------------------------
// OWNER:    Full control across jobs, media, recordings, destinations, members, and audit logs.
// PRODUCER: Operational control for live broadcasts (jobs, media, recordings, executing destinations).
//           Cannot manage members, view security audit logs, delete resources, or alter destination secrets.
// VIEWER:   Read-only visibility across jobs, media, recordings, destinations, and member roster.
//           No access to audit logs or any mutating/execute actions.
export const PERMISSION_MATRIX: Readonly<
  Record<WorkspaceRole, Readonly<Record<WorkspaceResource, readonly WorkspaceAction[]>>>
> = {
  OWNER: {
    jobs: ["read", "create", "update", "delete", "execute", "manage"],
    media: ["read", "create", "update", "delete", "execute", "manage"],
    recordings: ["read", "create", "update", "delete", "execute", "manage"],
    destinations: ["read", "create", "update", "delete", "execute", "manage"],
    members: ["read", "create", "update", "delete", "execute", "manage"],
    audit: ["read", "create", "update", "delete", "execute", "manage"],
  },
  PRODUCER: {
    jobs: ["read", "create", "update", "execute"],
    media: ["read", "create", "update"],
    recordings: ["read", "create", "execute"],
    destinations: ["read", "execute"],
    members: ["read"],
    audit: [],
  },
  VIEWER: {
    jobs: ["read"],
    media: ["read"],
    recordings: ["read"],
    destinations: ["read"],
    members: ["read"],
    audit: [],
  },
} as const

export const DEFAULT_INVITE_TTL_HOURS = 48
export const MAX_INVITE_TTL_HOURS = 168
export const REDACTED_VALUE = "[REDACTED]"

export class WorkspaceError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = "WorkspaceError"
    this.status = status
    this.code = code
  }
}

export function slugifyWorkspaceName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return base || "workspace"
}

export function hasPermission(
  role: WorkspaceRole,
  resource: WorkspaceResource,
  action: WorkspaceAction,
): boolean {
  const allowed = PERMISSION_MATRIX[role]?.[resource]
  return Boolean(allowed?.includes(action))
}

export function isActiveMember(
  membership: Pick<WorkspaceMemberRecord, "status" | "revokedAt"> | null | undefined,
): membership is Pick<WorkspaceMemberRecord, "status" | "revokedAt"> {
  if (!membership) return false
  if (membership.status !== "ACTIVE") return false
  if (membership.revokedAt != null) return false
  return true
}

/**
 * Enforces immediate revocation: checks the current membership record directly
 * rather than relying on cached JWT/session claims.
 */
export function assertActiveMembership(
  membership: WorkspaceMemberRecord | null | undefined,
  expectedWorkspaceId?: string,
): WorkspaceMemberRecord {
  if (!membership) {
    throw new WorkspaceError("Workspace membership not found.", 403, "WORKSPACE_ACCESS_DENIED")
  }
  if (membership.status === "REVOKED" || membership.revokedAt != null) {
    throw new WorkspaceError(
      "Your workspace access has been revoked.",
      403,
      "MEMBERSHIP_REVOKED",
    )
  }
  if (expectedWorkspaceId && membership.workspaceId !== expectedWorkspaceId) {
    throw new WorkspaceError(
      "Cross-workspace access is forbidden.",
      403,
      "WORKSPACE_BOUNDARY_VIOLATION",
    )
  }
  return membership
}

export function assertWorkspacePermission(
  membership: WorkspaceMemberRecord | null | undefined,
  resource: WorkspaceResource,
  action: WorkspaceAction,
): WorkspaceMemberRecord {
  const active = assertActiveMembership(membership)
  if (!hasPermission(active.role, resource, action)) {
    throw new WorkspaceError(
      `Role ${active.role} is not permitted to ${action} ${resource}.`,
      403,
      "PERMISSION_DENIED",
    )
  }
  return active
}

/**
 * Strict workspace boundary enforcement across jobs, media, recordings,
 * destinations, members, and audit resources.
 */
export function assertWorkspaceResourceAccess(params: {
  membership: WorkspaceMemberRecord | null | undefined
  resource: WorkspaceResource
  action: WorkspaceAction
  resourceWorkspaceId: string | null | undefined
}): WorkspaceMemberRecord {
  const active = assertWorkspacePermission(params.membership, params.resource, params.action)
  if (!params.resourceWorkspaceId || params.resourceWorkspaceId !== active.workspaceId) {
    throw new WorkspaceError(
      `Cross-workspace ${params.resource} access is forbidden.`,
      403,
      "WORKSPACE_BOUNDARY_VIOLATION",
    )
  }
  return active
}

// ---------------------------------------------------------------------------
// Last-owner protection & immediate revocation helpers
// ---------------------------------------------------------------------------

export function assertNotLastOwner(
  members: readonly WorkspaceMemberRecord[],
  targetUserId: string,
  intent: { type: "revoke" } | { type: "change_role"; role: WorkspaceRole },
): void {
  const target = members.find((m) => m.userId === targetUserId)
  if (!target || !isActiveMember(target)) {
    return
  }
  if (target.role !== "OWNER") {
    return
  }
  if (intent.type === "change_role" && intent.role === "OWNER") {
    return
  }

  const activeOwners = members.filter((m) => isActiveMember(m) && m.role === "OWNER")
  if (activeOwners.length <= 1) {
    throw new WorkspaceError(
      "Cannot remove or demote the last active workspace owner.",
      409,
      "LAST_OWNER_PROTECTED",
    )
  }
}

export function applyMemberRevocation(
  member: WorkspaceMemberRecord,
  actorUserId: string,
  now: Date = new Date(),
): WorkspaceMemberRecord {
  return {
    ...member,
    status: "REVOKED",
    revokedAt: now,
    revokedByUserId: actorUserId,
    updatedAt: now,
  }
}

// ---------------------------------------------------------------------------
// Expiring invite tokens (SHA-256 hashed at rest, single-use, revocable)
// ---------------------------------------------------------------------------

export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url")
}

export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex")
}

export function computeInviteExpiry(
  ttlHours: number = DEFAULT_INVITE_TTL_HOURS,
  now: Date = new Date(),
): Date {
  const clamped = Math.min(Math.max(1, Math.floor(ttlHours)), MAX_INVITE_TTL_HOURS)
  return new Date(now.getTime() + clamped * 60 * 60 * 1000)
}

function hashesMatch(expectedHex: string, actualHex: string): boolean {
  const a = Buffer.from(expectedHex, "utf8")
  const b = Buffer.from(actualHex, "utf8")
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export function validateInviteForAcceptance(
  invite: WorkspaceInviteRecord | null | undefined,
  rawToken: string,
  now: Date = new Date(),
): WorkspaceInviteRecord {
  if (!invite) {
    throw new WorkspaceError("Invite not found.", 404, "INVITE_NOT_FOUND")
  }
  const providedHash = hashInviteToken(rawToken)
  if (!hashesMatch(invite.tokenHash, providedHash)) {
    throw new WorkspaceError("Invalid invite token.", 403, "INVITE_TOKEN_INVALID")
  }
  if (invite.revokedAt != null) {
    throw new WorkspaceError("This invite has been revoked.", 410, "INVITE_REVOKED")
  }
  if (invite.acceptedAt != null) {
    throw new WorkspaceError("This invite has already been used.", 409, "INVITE_ALREADY_USED")
  }
  if (invite.expiresAt.getTime() <= now.getTime()) {
    throw new WorkspaceError("This invite has expired.", 410, "INVITE_EXPIRED")
  }
  return invite
}

// ---------------------------------------------------------------------------
// Secret-free audit logging
// ---------------------------------------------------------------------------

const SENSITIVE_KEY_PATTERN =
  /stream[_-]?key|token|password|passwd|secret|authorization|auth[_-]?header|cookie|api[_-]?key|private[_-]?key|credential|rtmp/i

const RTMP_URL_PATTERN = /\brtmps?:\/\/[^\s"'<>]+/gi
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi
const INLINE_SECRET_PATTERN =
  /\b(stream[_-]?key|token|secret|password|authorization|cookie)\s*([=:])\s*([^\s&,;"']+)/gi

export function sanitizeAuditString(value: string): string {
  return value
    .replace(RTMP_URL_PATTERN, "[REDACTED_RTMP_URL]")
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(INLINE_SECRET_PATTERN, `$1$2${REDACTED_VALUE}`)
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 8) return REDACTED_VALUE
  if (value === null || value === undefined) return value
  if (typeof value === "string") return sanitizeAuditString(value)
  if (typeof value === "number" || typeof value === "boolean") return value
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1))
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = REDACTED_VALUE
      } else {
        out[key] = sanitizeValue(entry, depth + 1)
      }
    }
    return out
  }
  return String(value)
}

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object") return {}
  return sanitizeValue(metadata, 0) as Record<string, unknown>
}

export function buildAuditEntry(params: {
  id?: string
  workspaceId: string
  actorUserId: string
  action: string
  targetType: string
  targetId?: string | null
  metadata?: Record<string, unknown> | null
  now?: Date
}): WorkspaceAuditLogRecord {
  return {
    id: params.id ?? randomBytes(12).toString("hex"),
    workspaceId: params.workspaceId,
    actorUserId: params.actorUserId,
    action: sanitizeAuditString(params.action),
    targetType: sanitizeAuditString(params.targetType),
    targetId: params.targetId ? sanitizeAuditString(params.targetId) : null,
    metadata: sanitizeAuditMetadata(params.metadata),
    createdAt: params.now ?? new Date(),
  }
}

// ---------------------------------------------------------------------------
// DTO serializers (never expose tokenHash; always sanitize audit metadata)
// ---------------------------------------------------------------------------

export function serializeMember(member: WorkspaceMemberRecord): WorkspaceMemberDTO {
  return {
    id: member.id,
    workspaceId: member.workspaceId,
    userId: member.userId,
    role: member.role,
    status: member.status,
    revokedAt: member.revokedAt ? member.revokedAt.toISOString() : null,
    createdAt: member.createdAt.toISOString(),
    user: member.user ?? null,
  }
}

export function serializeInvite(
  invite: WorkspaceInviteRecord,
  now: Date = new Date(),
): WorkspaceInviteDTO {
  let status: WorkspaceInviteDTO["status"] = "pending"
  if (invite.revokedAt != null) {
    status = "revoked"
  } else if (invite.acceptedAt != null) {
    status = "accepted"
  } else if (invite.expiresAt.getTime() <= now.getTime()) {
    status = "expired"
  }

  return {
    id: invite.id,
    workspaceId: invite.workspaceId,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt.toISOString(),
    acceptedAt: invite.acceptedAt ? invite.acceptedAt.toISOString() : null,
    revokedAt: invite.revokedAt ? invite.revokedAt.toISOString() : null,
    createdAt: invite.createdAt.toISOString(),
    status,
  }
}

export function serializeAuditLog(entry: WorkspaceAuditLogRecord): WorkspaceAuditLogDTO {
  return {
    id: entry.id,
    workspaceId: entry.workspaceId,
    actorUserId: entry.actorUserId,
    action: sanitizeAuditString(entry.action),
    targetType: sanitizeAuditString(entry.targetType),
    targetId: entry.targetId ? sanitizeAuditString(entry.targetId) : null,
    metadata: sanitizeAuditMetadata(entry.metadata),
    createdAt: entry.createdAt.toISOString(),
  }
}
