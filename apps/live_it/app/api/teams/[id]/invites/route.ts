import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  assertWorkspacePermission,
  computeInviteExpiry,
  generateInviteToken,
  hashInviteToken,
  sanitizeAuditMetadata,
  serializeInvite,
  serializeMember,
  validateInviteForAcceptance,
  WorkspaceError,
} from "@/lib/teams/permissions"
import {
  acceptInviteSchema,
  createInviteSchema,
  getWorkspaceAuditLogDelegate,
  getWorkspaceInviteDelegate,
  getWorkspaceMemberDelegate,
  revokeInviteSchema,
} from "@/lib/teams/types"

export const dynamic = "force-dynamic"

interface RouteContext {
  params: { id: string }
}

function getInviteDelegates() {
  return {
    members: getWorkspaceMemberDelegate(db),
    invites: getWorkspaceInviteDelegate(db),
    auditLogs: getWorkspaceAuditLogDelegate(db),
  }
}

async function writeAuditLog(params: {
  workspaceId: string
  actorUserId: string
  action: string
  targetType: string
  targetId?: string | null
  metadata?: Record<string, unknown>
}) {
  const { auditLogs } = getInviteDelegates()
  if (!auditLogs) return
  await auditLogs
    .create({
      data: {
        workspaceId: params.workspaceId,
        actorUserId: params.actorUserId,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId ?? null,
        metadata: sanitizeAuditMetadata(params.metadata),
      },
    })
    .catch(() => null)
}

function handleError(error: unknown, fallbackMessage: string) {
  if (error instanceof WorkspaceError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    )
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 })
}

export async function GET(_req: Request, context: RouteContext) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = context.params.id
  const { members, invites } = getInviteDelegates()
  if (!members || !invites) {
    return NextResponse.json({ invites: [], storageReady: false })
  }

  try {
    const membership = await members.findFirst({
      where: { workspaceId, userId },
    })
    assertWorkspacePermission(membership, "members", "manage")

    const rows = await invites.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
    })

    const now = new Date()
    return NextResponse.json({
      invites: rows.map((row) => serializeInvite(row, now)),
      storageReady: true,
    })
  } catch (error) {
    return handleError(error, "Unable to load workspace invites.")
  }
}

export async function POST(req: Request, context: RouteContext) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = context.params.id
  const { members, invites } = getInviteDelegates()
  if (!members || !invites) {
    return NextResponse.json(
      { error: "Team invites are not yet initialized in this environment." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => null)
  const parsed = createInviteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid invite details." },
      { status: 400 },
    )
  }

  try {
    const membership = await members.findFirst({
      where: { workspaceId, userId },
    })
    assertWorkspacePermission(membership, "members", "manage")

    const rawToken = generateInviteToken()
    const tokenHash = hashInviteToken(rawToken)
    const expiresAt = computeInviteExpiry(parsed.data.ttlHours)

    const created = await invites.create({
      data: {
        workspaceId,
        email: parsed.data.email,
        role: parsed.data.role,
        tokenHash,
        invitedByUserId: userId,
        expiresAt,
      },
    })

    await writeAuditLog({
      workspaceId,
      actorUserId: userId,
      action: "invite.created",
      targetType: "invite",
      targetId: created.id,
      metadata: {
        email: created.email,
        role: created.role,
        expiresAt: created.expiresAt.toISOString(),
        ttlHours: parsed.data.ttlHours,
      },
    })

    // Return the plaintext token exactly once; only its SHA-256 hash is stored.
    return NextResponse.json(
      {
        invite: serializeInvite(created),
        inviteToken: rawToken,
      },
      { status: 201 },
    )
  } catch (error) {
    return handleError(error, "Unable to create invite right now.")
  }
}

export async function PATCH(req: Request, context: RouteContext) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = context.params.id
  const { members, invites } = getInviteDelegates()
  if (!members || !invites) {
    return NextResponse.json(
      { error: "Team invites are not yet initialized in this environment." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => null)
  const parsed = acceptInviteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid invite token." },
      { status: 400 },
    )
  }

  try {
    const tokenHash = hashInviteToken(parsed.data.token)
    const invite = await invites.findFirst({
      where: { workspaceId, tokenHash },
    })

    const now = new Date()
    const valid = validateInviteForAcceptance(invite, parsed.data.token, now)

    const member = await members.upsert({
      where: {
        workspaceId_userId: { workspaceId, userId },
      },
      create: {
        workspaceId,
        userId,
        role: valid.role,
        status: "ACTIVE",
        invitedByUserId: valid.invitedByUserId,
      },
      update: {
        role: valid.role,
        status: "ACTIVE",
        revokedAt: null,
        revokedByUserId: null,
      },
    })

    await invites.update({
      where: { id: valid.id },
      data: {
        acceptedAt: now,
        acceptedByUserId: userId,
      },
    })

    await writeAuditLog({
      workspaceId,
      actorUserId: userId,
      action: "invite.accepted",
      targetType: "invite",
      targetId: valid.id,
      metadata: { role: valid.role },
    })

    return NextResponse.json({ member: serializeMember(member) })
  } catch (error) {
    return handleError(error, "Unable to accept invite right now.")
  }
}

export async function DELETE(req: Request, context: RouteContext) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = context.params.id
  const { members, invites } = getInviteDelegates()
  if (!members || !invites) {
    return NextResponse.json(
      { error: "Team invites are not yet initialized in this environment." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => null)
  const parsed = revokeInviteSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invite ID is required." },
      { status: 400 },
    )
  }

  try {
    const membership = await members.findFirst({
      where: { workspaceId, userId },
    })
    assertWorkspacePermission(membership, "members", "manage")

    const invite = await invites.findFirst({
      where: { id: parsed.data.inviteId, workspaceId },
    })
    if (!invite) {
      return NextResponse.json({ error: "Invite not found." }, { status: 404 })
    }

    const revoked = await invites.update({
      where: { id: invite.id },
      data: {
        revokedAt: new Date(),
        revokedByUserId: userId,
      },
    })

    await writeAuditLog({
      workspaceId,
      actorUserId: userId,
      action: "invite.revoked",
      targetType: "invite",
      targetId: invite.id,
      metadata: { email: invite.email, role: invite.role },
    })

    return NextResponse.json({ invite: serializeInvite(revoked) })
  } catch (error) {
    return handleError(error, "Unable to revoke invite right now.")
  }
}
