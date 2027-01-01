import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  assertWorkspacePermission,
  serializeAuditLog,
  WorkspaceError,
} from "@/lib/teams/permissions"
import {
  auditQuerySchema,
  getWorkspaceAuditLogDelegate,
  getWorkspaceMemberDelegate,
} from "@/lib/teams/types"

export const dynamic = "force-dynamic"

interface RouteContext {
  params: { id: string }
}

export async function GET(req: Request, context: RouteContext) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const workspaceId = context.params.id
  const members = getWorkspaceMemberDelegate(db)
  const auditLogs = getWorkspaceAuditLogDelegate(db)

  if (!members || !auditLogs) {
    return NextResponse.json({
      logs: [],
      storageReady: false,
    })
  }

  const url = new URL(req.url)
  const parsed = auditQuerySchema.safeParse({
    limit: url.searchParams.get("limit") ?? 50,
  })
  const limit = parsed.success ? parsed.data.limit : 50

  try {
    const membership = await members.findFirst({
      where: { workspaceId, userId },
    })
    assertWorkspacePermission(membership, "audit", "read")

    const rows = await auditLogs.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: limit,
    })

    // Defense-in-depth: sanitize metadata on read as well as on write.
    return NextResponse.json({
      logs: rows.map(serializeAuditLog),
      storageReady: true,
    })
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      )
    }
    return NextResponse.json(
      { error: "Unable to load audit logs right now." },
      { status: 500 },
    )
  }
}
