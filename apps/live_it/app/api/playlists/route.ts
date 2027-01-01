import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

const select = {
  id: true, name: true, loopMode: true, status: true, createdAt: true,
  items: { orderBy: { position: "asc" as const }, select: { id: true, position: true, video: { select: { id: true, title: true, duration: true } } } },
};

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ playlists: await db.playlist.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select }) });
  } catch { return NextResponse.json({ error: "Playlists unavailable" }, { status: 503 }); }
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 100) : "";
  const videoIds: unknown = body?.videoIds;
  const loopMode = body?.loopMode === "once" ? "once" : "loop";
  if (!name || !Array.isArray(videoIds) || !videoIds.length || videoIds.length > 200 || !videoIds.every(v => typeof v === "string"))
    return NextResponse.json({ error: "name and videoIds required" }, { status: 400 });
  const ids = videoIds as string[];
  try {
    const unique = [...new Set(ids)];
    const owned = await db.video.count({ where: { id: { in: unique }, userId } });
    if (owned !== unique.length) return NextResponse.json({ error: "Video not found" }, { status: 404 });
    const playlist = await db.playlist.create({
      data: { userId, name, loopMode, items: { create: ids.map((videoId, position) => ({ videoId, position })) } },
      select,
    });
    return NextResponse.json({ playlist }, { status: 201 });
  } catch { return NextResponse.json({ error: "Unable to create playlist" }, { status: 500 }); }
}
