import { z } from "zod"

export const WORKSPACE_ROLES = ["OWNER", "PRODUCER", "VIEWER"] as const
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number]

export const MEMBER_STATUSES = ["ACTIVE", "REVOKED"] as const
export type MemberStatus = (typeof MEMBER_STATUSES)[number]

export const WORKSPACE_RESOURCES = [
  "jobs",
  "media",
  "recordings",
  "destinations",
  "members",
  "audit",
] as const
export type WorkspaceResource = (typeof WORKSPACE_RESOURCES)[number]

export const WORKSPACE_ACTIONS = [
  "read",
  "create",
  "update",
  "delete",
  "execute",
  "manage",
] as const
export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number]

export interface WorkspaceRecord {
  id: string
  name: string
  slug: string
  ownerId: string
  createdAt: Date
  updatedAt: Date
}

export interface WorkspaceMemberRecord {
  id: string
  workspaceId: string
  userId: string
  role: WorkspaceRole
  status: MemberStatus
  invitedByUserId?: string | null
  revokedAt?: Date | null
  revokedByUserId?: string | null
  createdAt: Date
  updatedAt: Date
  user?: {
    id: string
    name: string | null
    email: string | null
    image: string | null
  } | null
}

export interface WorkspaceInviteRecord {
  id: string
  workspaceId: string
  email: string
  role: WorkspaceRole
  tokenHash: string
  invitedByUserId: string
  expiresAt: Date
  acceptedAt?: Date | null
  acceptedByUserId?: string | null
  revokedAt?: Date | null
  revokedByUserId?: string | null
  createdAt: Date
}

export interface WorkspaceAuditLogRecord {
  id: string
  workspaceId: string
  actorUserId: string
  action: string
  targetType: string
  targetId?: string | null
  metadata: Record<string, unknown>
  createdAt: Date
}

export interface WorkspaceMemberDTO {
  id: string
  workspaceId: string
  userId: string
  role: WorkspaceRole
  status: MemberStatus
  revokedAt: string | null
  createdAt: string
  user: {
    id: string
    name: string | null
    email: string | null
    image: string | null
  } | null
}

export interface WorkspaceDTO {
  id: string
  name: string
  slug: string
  ownerId: string
  role: WorkspaceRole
  memberCount: number
  createdAt: string
  updatedAt: string
  members?: WorkspaceMemberDTO[]
}

export interface WorkspaceInviteDTO {
  id: string
  workspaceId: string
  email: string
  role: WorkspaceRole
  expiresAt: string
  acceptedAt: string | null
  revokedAt: string | null
  createdAt: string
  status: "pending" | "accepted" | "revoked" | "expired"
}

export interface WorkspaceAuditLogDTO {
  id: string
  workspaceId: string
  actorUserId: string
  action: string
  targetType: string
  targetId: string | null
  metadata: Record<string, unknown>
  createdAt: string
}

// ---------------------------------------------------------------------------
// Zod request schemas
// ---------------------------------------------------------------------------

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters.")
    .max(64, "Workspace name must be 64 characters or fewer."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may only contain lowercase letters, numbers, and hyphens.")
    .min(2)
    .max(48)
    .optional(),
})

export const createInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  role: z.enum(WORKSPACE_ROLES).default("PRODUCER"),
  ttlHours: z.coerce.number().int().min(1).max(168).default(48),
})

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(16, "Invite token is required.").max(256),
})

export const revokeInviteSchema = z.object({
  inviteId: z.string().trim().min(1, "Invite ID is required."),
})

export const memberMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("revoke"),
    workspaceId: z.string().trim().min(1),
    targetUserId: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("change_role"),
    workspaceId: z.string().trim().min(1),
    targetUserId: z.string().trim().min(1),
    role: z.enum(WORKSPACE_ROLES),
  }),
])

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

// ---------------------------------------------------------------------------
// Typed Prisma delegate adapters (allows tsc --noEmit before migration runs)
// ---------------------------------------------------------------------------

export interface WorkspaceDelegate {
  findMany: (args?: Record<string, unknown>) => Promise<WorkspaceRecord[]>
  findUnique: (args: Record<string, unknown>) => Promise<WorkspaceRecord | null>
  create: (args: { data: Record<string, unknown> }) => Promise<WorkspaceRecord>
}

export interface WorkspaceMemberDelegate {
  findMany: (args?: Record<string, unknown>) => Promise<WorkspaceMemberRecord[]>
  findUnique: (args: Record<string, unknown>) => Promise<WorkspaceMemberRecord | null>
  findFirst: (args: Record<string, unknown>) => Promise<WorkspaceMemberRecord | null>
  create: (args: { data: Record<string, unknown> }) => Promise<WorkspaceMemberRecord>
  update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<WorkspaceMemberRecord>
  upsert: (args: {
    where: Record<string, unknown>
    create: Record<string, unknown>
    update: Record<string, unknown>
  }) => Promise<WorkspaceMemberRecord>
  count: (args?: Record<string, unknown>) => Promise<number>
}

export interface WorkspaceInviteDelegate {
  findMany: (args?: Record<string, unknown>) => Promise<WorkspaceInviteRecord[]>
  findUnique: (args: Record<string, unknown>) => Promise<WorkspaceInviteRecord | null>
  findFirst: (args: Record<string, unknown>) => Promise<WorkspaceInviteRecord | null>
  create: (args: { data: Record<string, unknown> }) => Promise<WorkspaceInviteRecord>
  update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<WorkspaceInviteRecord>
}

export interface WorkspaceAuditLogDelegate {
  findMany: (args?: Record<string, unknown>) => Promise<WorkspaceAuditLogRecord[]>
  create: (args: { data: Record<string, unknown> }) => Promise<WorkspaceAuditLogRecord>
}

type DynamicClient = Record<string, unknown>

function readDelegate<T>(client: unknown, key: string): T | null {
  if (!client || typeof client !== "object") return null
  const candidate = (client as DynamicClient)[key]
  if (!candidate || typeof candidate !== "object") return null
  return candidate as T
}

export function getWorkspaceDelegate(client: unknown): WorkspaceDelegate | null {
  return readDelegate<WorkspaceDelegate>(client, "workspace")
}

export function getWorkspaceMemberDelegate(client: unknown): WorkspaceMemberDelegate | null {
  return readDelegate<WorkspaceMemberDelegate>(client, "workspaceMember")
}

export function getWorkspaceInviteDelegate(client: unknown): WorkspaceInviteDelegate | null {
  return readDelegate<WorkspaceInviteDelegate>(client, "workspaceInvite")
}

export function getWorkspaceAuditLogDelegate(client: unknown): WorkspaceAuditLogDelegate | null {
  return readDelegate<WorkspaceAuditLogDelegate>(client, "workspaceAuditLog")
}
