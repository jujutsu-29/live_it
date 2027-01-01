import { NextRequest, NextResponse } from "next/server"
import { request as httpsRequest } from "node:https"
import { X509Certificate } from "node:crypto"
import { auth } from "@/lib/auth"
import { db } from "@liveit/db"
import type { StreamHealthSnapshot, TelemetryResponse } from "@/lib/telemetry"

export const dynamic = "force-dynamic"

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/

function isValidId(value: string | null): value is string {
  return typeof value === "string" && ID_PATTERN.test(value)
}

async function fetchTelemetryFromSource(
  path: string,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const base = process.env.WORKER_URL
  const token = process.env.WORKER_TOKEN
  const encoded = process.env.WORKER_TLS_CERT_BASE64

  if (!base || !token || !encoded) {
    return { ok: false, status: 503, data: null }
  }

  let target: URL
  let cert: string
  try {
    target = new URL(path, base)
    if (target.protocol !== "https:" || target.origin !== new URL(base).origin) {
      return { ok: false, status: 502, data: null }
    }
    cert = Buffer.from(encoded, "base64").toString("utf8")
    new X509Certificate(cert)
  } catch {
    return { ok: false, status: 502, data: null }
  }

  return new Promise((resolve) => {
    const req = httpsRequest(
      target,
      {
        method: "GET",
        ca: cert,
        rejectUnauthorized: true,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
        },
      },
      (res) => {
        let body = ""
        res.setEncoding("utf8")
        res.on("data", (chunk) => {
          body += chunk
          if (body.length > 262_144) {
            req.destroy(new Error("Telemetry response too large"))
          }
        })
        res.on("end", () => {
          try {
            const parsed = JSON.parse(body)
            const status = res.statusCode ?? 502
            resolve({ ok: status >= 200 && status < 300, status, data: parsed })
          } catch {
            resolve({ ok: false, status: res.statusCode ?? 502, data: null })
          }
        })
        res.on("error", () => resolve({ ok: false, status: 502, data: null }))
      },
    )

    req.setTimeout(5000, () => req.destroy(new Error("Telemetry timeout")))
    req.on("error", () => resolve({ ok: false, status: 502, data: null }))
    req.end()
  })
}

async function loadUserTelemetry(
  userId: string,
  videoId: string | null,
): Promise<TelemetryResponse> {
  const path = videoId
    ? `/telemetry/${encodeURIComponent(videoId)}?userId=${encodeURIComponent(userId)}`
    : `/telemetry?userId=${encodeURIComponent(userId)}`

  const result = await fetchTelemetryFromSource(path)
  const updatedAt = new Date().toISOString()

  if (!result.ok) {
    if (result.status === 404 && videoId) {
      return { streams: [], available: true, updatedAt }
    }
    return {
      streams: [],
      available: false,
      message: "Live stream telemetry is currently unavailable. Please check back shortly.",
      updatedAt,
    }
  }

  if (videoId) {
    const snap = result.data as StreamHealthSnapshot | null
    const owned = snap && snap.userId === userId ? [snap] : []
    return { streams: owned, available: true, updatedAt }
  }

  const payload = result.data as { streams?: StreamHealthSnapshot[] } | null
  const streams = Array.isArray(payload?.streams)
    ? payload.streams.filter((s) => s.userId === userId)
    : []

  return { streams, available: true, updatedAt }
}

export async function GET(request: NextRequest) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const videoIdParam = request.nextUrl.searchParams.get("videoId")
  if (videoIdParam !== null) {
    if (!isValidId(videoIdParam)) {
      return NextResponse.json({ error: "Invalid videoId" }, { status: 400 })
    }
    const video = await db.video.findFirst({
      where: { id: videoIdParam, userId },
      select: { id: true },
    })
    if (!video) {
      return NextResponse.json({ error: "Broadcast not found" }, { status: 404 })
    }
  }

  const wantsStream = request.nextUrl.searchParams.get("stream") === "1"
  if (!wantsStream) {
    const snapshot = await loadUserTelemetry(userId, videoIdParam)
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    })
  }

  const encoder = new TextEncoder()
  let closed = false

  const stream = new ReadableStream({
    async start(controller) {
      const sendSnapshot = async () => {
        if (closed) return
        const payload = await loadUserTelemetry(userId, videoIdParam)
        if (closed) return
        controller.enqueue(
          encoder.encode(`event: telemetry\ndata: ${JSON.stringify(payload)}\n\n`),
        )
      }

      await sendSnapshot()

      const pollTimer = setInterval(() => {
        void sendSnapshot()
      }, 3000)

      const keepaliveTimer = setInterval(() => {
        if (closed) return
        controller.enqueue(encoder.encode(": keepalive\n\n"))
      }, 15_000)

      const cleanup = () => {
        if (closed) return
        closed = true
        clearInterval(pollTimer)
        clearInterval(keepaliveTimer)
        try {
          controller.close()
        } catch {
          // Stream may already be closed.
        }
      }

      request.signal.addEventListener("abort", cleanup, { once: true })
    },
    cancel() {
      closed = true
    },
  })

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
