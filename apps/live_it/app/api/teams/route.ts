import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  assertNotLastOwner,
  assertWorkspacePermission,
  sanitizeAuditMetadata,
  serializeMember,
  slugifyWorkspaceName,
  WorkspaceError,
} from "@/lib/teams/permissions"
import {
  createWorkspaceSchema,
  getWorkspaceAuditLogDelegate,
  getWorkspaceDelegate,
  getWorkspaceMemberDelegate,
  memberMutationSchema,
  type WorkspaceDTO,
} from "@/lib/teams/types"

export const dynamic = "force-dynamic"

function getTeamDelegates() {
  return {
    workspaces: getWorkspaceDelegate(db),
    members: getWorkspaceMemberDelegate(db),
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
  const { auditLogs } = getTeamDelegates()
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

function handleWorkspaceError(error: unknown, fallbackMessage: string) {
  if (error instanceof WorkspaceError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    )
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 })
}

export async function GET() {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { workspaces, members } = getTeamDelegates()
  if (!workspaces || !members) {
    return NextResponse.json({
      workspaces: [],
      storageReady: false,
    })
  }

  try {
    // Always query active memberships from the database so revoked members
    // lose access immediately without waiting for session/JWT expiry.
    const activeMemberships = await members.findMany({
      where: {
        userId,
        status: "ACTIVE",
        revokedAt: null,
      },
      orderBy: { createdAt: "asc" },
    })

    const results: WorkspaceDTO[] = []
    for (const membership of activeMemberships) {
      const workspace = await workspaces.findUnique({
        where: { id: membership.workspaceId },
      })
      if (!workspace) continue

      const roster = await members.findMany({
        where: { workspaceId: workspace.id },
        include: {
          user: {
            select: { id: true, name: true, email: true, image: true },
          },
        },
        orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      })

      const activeCount = roster.filter(
        (m) => m.status === "ACTIVE" && m.revokedAt == null,
      ).length

      results.push({
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        ownerId: workspace.ownerId,
        role: membership.role,
        memberCount: activeCount,
        createdAt: workspace.createdAt.toISOString(),
        updatedAt: workspace.updatedAt.toISOString(),
        members: roster.map(serializeMember),
      })
    }

    return NextResponse.json({
      workspaces: results,
      storageReady: true,
    })
  } catch (error) {
    return handleWorkspaceError(error, "Workspaces are temporarily unavailable.")
  }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { workspaces, members } = getTeamDelegates()
  if (!workspaces || !members) {
    return NextResponse.json(
      { error: "Team workspaces are not yet initialized in this environment." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => null)
  const parsed = createWorkspaceSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid workspace details." },
      { status: 400 },
    )
  }

  try {
    const baseSlug = parsed.data.slug ?? slugifyWorkspaceName(parsed.data.name)
    let slug = baseSlug
    const existing = await workspaces.findUnique({ where: { slug } })
    if (existing) {
      if (parsed.data.slug) {
        return NextResponse.json(
          { error: "That workspace slug is already taken." },
          { status: 409 },
        )
      }
      slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`
    }

    const created = await workspaces.create({
      data: {
        name: parsed.data.name,
        slug,
        ownerId: userId,
      },
    })

    const ownerMember = await members.create({
      data: {
        workspaceId: created.id,
        userId,
        role: "OWNER",
        status: "ACTIVE",
        invitedByUserId: userId,
      },
    })

    await writeAuditLog({
      workspaceId: created.id,
      actorUserId: userId,
      action: "workspace.created",
      targetType: "workspace",
      targetId: created.id,
      metadata: { name: created.name, slug: created.slug },
    })

    return NextResponse.json(
      {
        workspace: {
          id: created.id,
          name: created.name,
          slug: created.slug,
          ownerId: created.ownerId,
          role: "OWNER",
          memberCount: 1,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
          members: [serializeMember(ownerMember)],
        } satisfies WorkspaceDTO,
      },
      { status: 201 },
    )
  } catch (error) {
    return handleWorkspaceError(error, "Unable to create workspace right now.")
  }
}

export async function PATCH(req: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { members } = getTeamDelegates()
  if (!members) {
    return NextResponse.json(
      { error: "Team workspaces are not yet initialized in this environment." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => null)
  const parsed = memberMutationSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid member update." },
      { status: 400 },
    )
  }

  const { workspaceId, targetUserId } = parsed.data

  try {
    const actorMembership = await members.findFirst({
      where: { workspaceId, userId },
    })
    assertWorkspacePermission(actorMembership, "members", "manage")

    const roster = await members.findMany({
      where: { workspaceId },
    })
    const targetMember = roster.find((m) => m.userId === targetUserId)
    if (!targetMember) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 })
    }

    if (parsed.data.action === "revoke") {
      assertNotLastOwner(roster, targetUserId, { type: "revoke" })

      const revoked = await members.update({
        where: { id: targetMember.id },
        data: {
          status: "REVOKED",
          revokedAt: new Date(),
          revokedByUserId: userId,
        },
      })

      await writeAuditLog({
        workspaceId,
        actorUserId: userId,
        action: "member.revoked",
        targetType: "member",
        targetId: targetUserId,
        metadata: { previousRole: targetMember.role },
      })

      return NextResponse.json({ member: serializeMember(revoked) })
    }

    assertNotLastOwner(roster, targetUserId, {
      type: "change_role",
      role: parsed.data.role,
    })

    const updated = await members.update({
      where: { id: targetMember.id },
      data: { role: parsed.data.role },
    })

    await writeAuditLog({
      workspaceId,
      actorUserId: userId,
      action: "member.role_changed",
      targetType: "member",
      targetId: targetUserId,
      metadata: {
        previousRole: targetMember.role,
        nextRole: parsed.data.role,
      },
    })

    return NextResponse.json({ member: serializeMember(updated) })
  } catch (error) {
    return handleWorkspaceError(error, "Unable to update workspace member.")
  }
}
