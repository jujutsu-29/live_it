import { NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import { decrypt } from "@/lib/stream-key";
import { workerRequest } from "@/lib/worker-client";

export const dynamic = "force-dynamic";

function ingestKeyFor(userId: string): string {
  const secret = process.env.STREAM_KEY_ENCRYPTION_KEY;
  if (!secret) throw new Error("Ingest is not configured");
  return "pr_" + createHmac("sha256", secret).update("ingest:" + userId).digest("base64url").slice(0, 32);
}

function ingestServerUrl(): string {
  const host = process.env.INGEST_PUBLIC_HOST || (process.env.WORKER_URL ? new URL(process.env.WORKER_URL).hostname : "localhost");
  return `rtmp://${host}:${process.env.INGEST_RTMP_PORT || "1935"}/live`;
}

async function relayStatus(userId: string) {
  try {
    const r = await workerRequest("/ingest/status", { userId });
    return r.status === 200 ? r.data : { status: "stopped", uptime: 0, destinations: 0 };
  } catch {
    return { status: "stopped", uptime: 0, destinations: 0 };
  }
}

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const user = await db.user.findUnique({ where: { id: userId }, select: { streamKey: true } });
    return NextResponse.json({
      ingestServerUrl: ingestServerUrl(),
      ingestKey: ingestKeyFor(userId),
      youtubeConnected: Boolean(user?.streamKey),
      relayStatus: await relayStatus(userId),
    });
  } catch {
    return NextResponse.json({ error: "Ingest unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (action !== "start" && action !== "stop") return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  try {
    if (action === "stop") {
      const r = await workerRequest("/ingest/stop", { userId });
      return NextResponse.json(r.data, { status: r.status });
    }
    const user = await db.user.findUnique({ where: { id: userId }, select: { streamKey: true } });
    if (!user?.streamKey) return NextResponse.json({ error: "Connect YouTube first" }, { status: 400 });
    const youtubeStreamKey = await decrypt(user.streamKey);
    if (!youtubeStreamKey) return NextResponse.json({ error: "Stream key unavailable" }, { status: 500 });
    const r = await workerRequest("/ingest/start", { userId, ingestKey: ingestKeyFor(userId), youtubeStreamKey });
    return NextResponse.json(r.data, { status: r.status });
  } catch {
    return NextResponse.json({ error: "Relay request failed" }, { status: 502 });
  }
}
