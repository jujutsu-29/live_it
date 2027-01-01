import { timingSafeEqual } from "node:crypto"
import { type NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import {
  getClusterMetrics,
  listClusterWorkers,
  markWorkerDraining,
  placeBroadcastWithQuota,
  registerWorkerHeartbeat,
  releaseBroadcastLease,
  renewBroadcastLease,
  type WorkerResourceReport,
} from "@/lib/worker-placement"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function isValidWorkerToken(request: NextRequest): boolean {
  const configured = process.env.WORKER_TOKEN
  if (!configured) return false
  const expected = Buffer.from(`Bearer ${configured}`)
  const presented = Buffer.from(request.headers.get("authorization") ?? "")
  return (
    expected.length === presented.length && timingSafeEqual(expected, presented)
  )
}

async function authorizeAdmin(
  request: NextRequest,
): Promise<{ ok: true; actor: string } | { ok: false; status: 401 | 403; error: string }> {
  if (isValidWorkerToken(request)) {
    return { ok: true, actor: "worker-token" }
  }

  const session = await auth()
  const userId = session?.user?.id
  if (!userId) {
    return { ok: false, status: 401, error: "Unauthorized" }
  }

  const adminAllowlist = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)

  if (adminAllowlist.length > 0) {
    const email = (session.user?.email ?? "").trim().toLowerCase()
    if (!email || !adminAllowlist.includes(email)) {
      return { ok: false, status: 403, error: "Admin access required" }
    }
  }

  return { ok: true, actor: userId }
}

export async function GET(request: NextRequest) {
  const access = await authorizeAdmin(request)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  return NextResponse.json({
    metrics: getClusterMetrics(),
    workers: listClusterWorkers(),
  })
}

export async function POST(request: NextRequest) {
  const access = await authorizeAdmin(request)
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status })
  }

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 },
    )
  }

  const action = typeof body.action === "string" ? body.action.trim() : ""

  if (action === "heartbeat") {
    const workerId =
      typeof body.workerId === "string" ? body.workerId.trim() : ""
    const resources = body.resources as WorkerResourceReport | undefined
    if (!workerId || !resources || typeof resources !== "object") {
      return NextResponse.json(
        { error: "workerId and resources are required for heartbeat" },
        { status: 400 },
      )
    }

    const worker = registerWorkerHeartbeat({
      workerId,
      baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
      region: typeof body.region === "string" ? body.region : undefined,
      status: body.status === "draining" ? "draining" : "active",
      resources,
    })

    return NextResponse.json({
      worker,
      metrics: getClusterMetrics(),
    })
  }

  if (action === "drain") {
    const workerId =
      typeof body.workerId === "string" ? body.workerId.trim() : ""
    if (!workerId) {
      return NextResponse.json(
        { error: "workerId is required to drain a worker" },
        { status: 400 },
      )
    }

    const worker = markWorkerDraining(workerId)
    if (!worker) {
      return NextResponse.json(
        { error: `Worker ${workerId} not found` },
        { status: 404 },
      )
    }

    return NextResponse.json({
      worker,
      metrics: getClusterMetrics(),
    })
  }

  if (action === "place") {
    const result = await placeBroadcastWithQuota({
      outputKey: String(body.outputKey ?? ""),
      broadcastId: String(body.broadcastId ?? ""),
      userId: String(body.userId ?? ""),
      enqueuedAt:
        typeof body.enqueuedAt === "number" ? body.enqueuedAt : undefined,
      preferredRegion:
        typeof body.preferredRegion === "string"
          ? body.preferredRegion
          : undefined,
      leaseTtlMs:
        typeof body.leaseTtlMs === "number" ? body.leaseTtlMs : undefined,
    })

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, code: result.code, metrics: getClusterMetrics() },
        { status: result.status },
      )
    }

    return NextResponse.json({
      placement: {
        workerId: result.workerId,
        lease: result.lease,
        score: result.score,
        takeover: result.takeover,
      },
      metrics: getClusterMetrics(),
    })
  }

  if (action === "renew") {
    const result = renewBroadcastLease(
      String(body.outputKey ?? ""),
      String(body.workerId ?? ""),
      Number(body.fencingToken),
      typeof body.leaseTtlMs === "number" ? body.leaseTtlMs : undefined,
    )
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 409 })
    }
    return NextResponse.json({ lease: result.lease })
  }

  if (action === "release") {
    const result = releaseBroadcastLease(
      String(body.outputKey ?? ""),
      String(body.workerId ?? ""),
      typeof body.fencingToken === "number" ? body.fencingToken : undefined,
    )
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 409 })
    }
    return NextResponse.json({
      released: result.released,
      metrics: getClusterMetrics(),
    })
  }

  return NextResponse.json(
    {
      error:
        "Unsupported action. Expected one of: heartbeat, drain, place, renew, release",
    },
    { status: 400 },
  )
}
