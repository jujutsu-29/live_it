import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { z } from "zod";
import { auth } from "@/lib/auth";

export const dynamic = "force-dynamic";

const schedulePostSchema = z.object({
  videoId: z.string().min(1, "Please select a video to schedule."),
  scheduledStartAt: z
    .string()
    .datetime({ offset: true, message: "scheduledStartAt must be a valid ISO timestamp." }),
  durationMinutes: z
    .number()
    .int("Duration must be a whole number of minutes.")
    .min(15, "Duration must be at least 15 minutes.")
    .max(1440, "Duration cannot exceed 1440 minutes (24 hours)."),
});

class ScheduleConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleConflictError";
  }
}

export async function GET() {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const jobs = await db.videoJob.findMany({
      where: {
        status: "pending",
        video: {
          userId,
          live_startedAt: { not: null },
        },
      },
      include: {
        video: {
          select: {
            id: true,
            title: true,
            description: true,
            thumbnail: true,
            status: true,
            live_startedAt: true,
            live_stoppedAt: true,
          },
        },
      },
      orderBy: {
        video: {
          live_startedAt: "asc",
        },
      },
    });

    const schedules = jobs
      .filter((job) => job.video.live_startedAt !== null)
      .map((job) => {
        const startDate = job.video.live_startedAt!;
        const endDate = job.video.live_stoppedAt;
        const durationMinutes = endDate
          ? Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 60_000))
          : null;

        return {
          jobId: job.id,
          videoId: job.videoId,
          status: job.status,
          scheduledStartAt: startDate.toISOString(),
          scheduledEndAt: endDate ? endDate.toISOString() : null,
          durationMinutes,
          video: {
            id: job.video.id,
            title: job.video.title,
            description: job.video.description,
            thumbnail: job.video.thumbnail,
            status: job.video.status,
          },
        };
      });

    return NextResponse.json({ schedules });
  } catch (error) {
    console.error("Failed to fetch scheduled streams:", error);
    return NextResponse.json(
      { error: "Failed to load scheduled streams." },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }

    const parsed = schedulePostSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Invalid schedule payload.";
      return NextResponse.json(
        { error: firstIssue, details: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { videoId, scheduledStartAt, durationMinutes } = parsed.data;
    const startDate = new Date(scheduledStartAt);
    if (Number.isNaN(startDate.getTime())) {
      return NextResponse.json(
        { error: "scheduledStartAt must be a valid ISO timestamp." },
        { status: 400 },
      );
    }

    const minStartTime = Date.now() + 60_000;
    if (startDate.getTime() <= minStartTime) {
      return NextResponse.json(
        { error: "Scheduled start time must be at least 1 minute in the future." },
        { status: 400 },
      );
    }

    const endDate = new Date(startDate.getTime() + durationMinutes * 60_000);

    const [user, video] = await Promise.all([
      db.user.findUnique({
        where: { id: userId },
        select: { streamKey: true },
      }),
      db.video.findUnique({
        where: { id: videoId },
        select: {
          id: true,
          userId: true,
          s3Key: true,
          status: true,
          title: true,
        },
      }),
    ]);

    if (!user?.streamKey || !user.streamKey.trim()) {
      return NextResponse.json(
        {
          error:
            "You need to configure your YouTube stream key in Stream Settings before scheduling a broadcast.",
        },
        { status: 400 },
      );
    }

    if (!video || video.userId !== userId) {
      return NextResponse.json(
        { error: "Video not found or you do not have permission to schedule it." },
        { status: 404 },
      );
    }

    if (video.status === "deleted") {
      return NextResponse.json(
        { error: "Deleted videos cannot be scheduled." },
        { status: 400 },
      );
    }

    if (!video.s3Key) {
      return NextResponse.json(
        {
          error:
            "This video is missing uploaded media storage (s3Key) and cannot be scheduled.",
        },
        { status: 400 },
      );
    }

    const createdJob = await db.$transaction(async (tx) => {
      const existingPendingJobs = await tx.videoJob.findMany({
        where: {
          status: "pending",
          video: {
            userId,
          },
        },
        include: {
          video: {
            select: {
              id: true,
              title: true,
              live_startedAt: true,
              live_stoppedAt: true,
            },
          },
        },
      });

      const duplicateForVideo = existingPendingJobs.find(
        (existing) => existing.videoId === video.id,
      );
      if (duplicateForVideo) {
        throw new ScheduleConflictError(
          "This video already has a pending scheduled broadcast. Cancel the existing schedule first.",
        );
      }

      const overlappingJob = existingPendingJobs.find((existing) => {
        const existingStart = existing.video.live_startedAt;
        if (!existingStart) return false;
        const existingEnd =
          existing.video.live_stoppedAt ??
          new Date(existingStart.getTime() + 60 * 60_000);
        return startDate < existingEnd && endDate > existingStart;
      });

      if (overlappingJob) {
        throw new ScheduleConflictError(
          `This schedule overlaps with "${overlappingJob.video.title}". Please choose a non-overlapping time window.`,
        );
      }

      await tx.video.update({
        where: { id: video.id },
        data: {
          live_startedAt: startDate,
          live_stoppedAt: endDate,
        },
      });

      return tx.videoJob.create({
        data: {
          videoId: video.id,
          status: "pending",
          s3Key: video.s3Key,
        },
      });
    });

    return NextResponse.json(
      {
        success: true,
        jobId: createdJob.id,
        videoId: video.id,
        scheduledStartAt: startDate.toISOString(),
        scheduledEndAt: endDate.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ScheduleConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Failed to create scheduled stream:", error);
    return NextResponse.json(
      { error: "Failed to schedule broadcast." },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    let rawJobId: unknown = url.searchParams.get("jobId");

    if (rawJobId === null || rawJobId === "") {
      try {
        const body = (await req.json()) as { jobId?: unknown };
        rawJobId = body?.jobId;
      } catch {
        // Ignore empty or non-JSON body; handled by validation below.
      }
    }

    const jobId = typeof rawJobId === "number" ? rawJobId : Number(rawJobId);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json(
        { error: "A valid numeric jobId is required." },
        { status: 400 },
      );
    }

    const existingJob = await db.videoJob.findUnique({
      where: { id: jobId },
      include: {
        video: {
          select: {
            id: true,
            userId: true,
          },
        },
      },
    });

    if (!existingJob || existingJob.video.userId !== userId) {
      return NextResponse.json(
        { error: "Scheduled broadcast not found." },
        { status: 404 },
      );
    }

    if (existingJob.status !== "pending") {
      return NextResponse.json(
        {
          error: `Cannot cancel broadcast with status "${existingJob.status}". Only pending schedules can be cancelled.`,
        },
        { status: 409 },
      );
    }

    await db.$transaction([
      db.videoJob.delete({
        where: { id: existingJob.id },
      }),
      db.video.update({
        where: { id: existingJob.videoId },
        data: {
          live_startedAt: null,
          live_stoppedAt: null,
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      jobId: existingJob.id,
      videoId: existingJob.videoId,
    });
  } catch (error) {
    console.error("Failed to cancel scheduled stream:", error);
    return NextResponse.json(
      { error: "Failed to cancel scheduled broadcast." },
      { status: 500 },
    );
  }
}
