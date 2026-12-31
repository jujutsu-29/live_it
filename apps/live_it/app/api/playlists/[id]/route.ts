import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import { decrypt } from "@/lib/stream-key";
import { workerRequest } from "@/lib/worker-client";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const select = {
  id: true, name: true, loopMode: true, status: true, createdAt: true,
  items: { orderBy: { position: "asc" as const }, select: { id: true, position: true, video: { select: { id: true, title: true, duration: true } } } },
};

async function owned(ctx: Ctx): Promise<{ error: NextResponse } | { error?: undefined; userId: string; id: string; status: string }> {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { id } = await ctx.params;
  const playlist = await db.playlist.findFirst({ where: { id, userId }, select: { id: true, status: true } });
  if (!playlist) return { error: NextResponse.json({ error: "Playlist not found" }, { status: 404 }) };
  return { userId, id, status: playlist.status };
}

export async function GET(_req: Request, ctx: Ctx) {
  const o = await owned(ctx);
  if (o.error) return o.error;
  return NextResponse.json({ playlist: await db.playlist.findUnique({ where: { id: o.id }, select }) });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const o = await owned(ctx);
  if (o.error) return o.error;
  if (o.status === "live") return NextResponse.json({ error: "Stop the playlist first" }, { status: 409 });
  const body = await req.json().catch(() => null);
  const data: { name?: string; loopMode?: "loop" | "once" } = {};
  if (typeof body?.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 100);
  if (body?.loopMode === "loop" || body?.loopMode === "once") data.loopMode = body.loopMode;
  const videoIds: unknown = body?.videoIds;
  if (videoIds !== undefined && (!Array.isArray(videoIds) || !videoIds.length || videoIds.length > 200 || !videoIds.every(v => typeof v === "string")))
    return NextResponse.json({ error: "Invalid videoIds" }, { status: 400 });
  try {
    if (videoIds) {
      const ids = videoIds as string[];
      const unique = [...new Set(ids)];
      if (await db.video.count({ where: { id: { in: unique }, userId: o.userId } }) !== unique.length)
        return NextResponse.json({ error: "Video not found" }, { status: 404 });
      await db.$transaction([
        db.playlistItem.deleteMany({ where: { playlistId: o.id } }),
        db.playlist.update({ where: { id: o.id }, data: { ...data, items: { create: ids.map((videoId, position) => ({ videoId, position })) } } }),
      ]);
    } else if (Object.keys(data).length) {
      await db.playlist.update({ where: { id: o.id }, data });
    }
    return NextResponse.json({ playlist: await db.playlist.findUnique({ where: { id: o.id }, select }) });
  } catch { return NextResponse.json({ error: "Unable to update playlist" }, { status: 500 }); }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const o = await owned(ctx);
  if (o.error) return o.error;
  if (o.status === "live") return NextResponse.json({ error: "Stop the playlist first" }, { status: 409 });
  await db.playlist.deleteMany({ where: { id: o.id, userId: o.userId } });
  return NextResponse.json({ success: true });
}

/** Body: { action: "start" | "stop" } */
export async function POST(req: Request, ctx: Ctx) {
  const o = await owned(ctx);
  if (o.error) return o.error;
  const body = await req.json().catch(() => null);
  try {
    if (body?.action === "start") {
      const user = await db.user.findUnique({ where: { id: o.userId }, select: { streamKey: true } });
      if (!user?.streamKey) return NextResponse.json({ error: "Set your YouTube stream key first" }, { status: 400 });
      const streamKey = await decrypt(user.streamKey);
      if (!streamKey) return NextResponse.json({ error: "Stream key unavailable" }, { status: 500 });
      const result = await workerRequest("/start-playlist", { id: o.id, userId: o.userId, streamKey });
      if (result.status === 202) await db.playlist.update({ where: { id: o.id }, data: { status: "live" } });
      return NextResponse.json(result.data, { status: result.status });
    }
    if (body?.action === "stop") {
      const result = await workerRequest("/stop-playlist", { id: o.id, userId: o.userId });
      return NextResponse.json(result.data, { status: result.status });
    }
    return NextResponse.json({ error: "action must be start or stop" }, { status: 400 });
  } catch { return NextResponse.json({ error: "Worker unavailable" }, { status: 503 }); }
}
