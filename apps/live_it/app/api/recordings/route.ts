import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";
import { callWorker } from "@/lib/worker-client";

export const dynamic = "force-dynamic";

const recordingActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    videoId: z.string().trim().min(1).max(100),
    title: z.string().trim().max(160).optional(),
  }),
  z.object({
    action: z.literal("stop"),
    title: z.string().trim().max(160).optional(),
  }),
]);

const DEFAULT_STATUS = {
  isRecording: false,
  startedAt: null as string | null,
  videoId: null as string | null,
  title: null as string | null,
};

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [recordings, videos, workerStatus] = await Promise.all([
      db.video.findMany({
        where: {
          userId,
          s3Key: { startsWith: "recordings/" },
        },
        orderBy: { addedDate: "desc" },
        select: {
          id: true,
          title: true,
          description: true,
          s3Key: true,
          duration: true,
          size: true,
          status: true,
          addedDate: true,
        },
      }),
      db.video.findMany({
        where: {
          userId,
          s3Key: { not: null },
          status: { not: "deleted" },
        },
        orderBy: { addedDate: "desc" },
        select: {
          id: true,
          title: true,
          status: true,
          duration: true,
        },
      }),
      callWorker("/recordings/status", { userId }),
    ]);

    const status =
      workerStatus.ok && workerStatus.data
        ? {
            isRecording: Boolean(workerStatus.data.isRecording),
            startedAt:
              typeof workerStatus.data.startedAt === "string"
                ? workerStatus.data.startedAt
                : null,
            videoId:
              typeof workerStatus.data.videoId === "string"
                ? workerStatus.data.videoId
                : null,
            title:
              typeof workerStatus.data.title === "string"
                ? workerStatus.data.title
                : null,
          }
        : DEFAULT_STATUS;

    return NextResponse.json({ recordings, status, videos });
  } catch {
    return NextResponse.json(
      { error: "Failed to load recordings" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = recordingActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recording request payload" },
      { status: 400 },
    );
  }

  const input = parsed.data;

  try {
    if (input.action === "start") {
      const video = await db.video.findFirst({
        where: { id: input.videoId, userId },
        select: { id: true, userId: true, title: true, s3Key: true },
      });

      if (!video || video.userId !== userId || !video.s3Key) {
        return NextResponse.json(
          { error: "Source video not found" },
          { status: 404 },
        );
      }

      const result = await callWorker("/recordings/start", {
        videoId: video.id,
        userId,
        title: input.title || `${video.title} (Recording)`,
      });

      return NextResponse.json(
        result.data ?? { error: result.error || "Failed to start recording" },
        { status: result.status },
      );
    }

    const result = await callWorker("/recordings/stop", {
      userId,
      ...(input.title ? { title: input.title } : {}),
    });

    return NextResponse.json(
      result.data ?? { error: result.error || "Failed to stop recording" },
      { status: result.status },
    );
  } catch {
    return NextResponse.json(
      { error: "Recording worker request failed" },
      { status: 502 },
    );
  }
}
