import { NextResponse } from "next/server";
import { db } from "@liveit/db";
import { auth } from "@/lib/auth";

export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  const { videoUrl } = await req.json();

  if (!userId || !videoUrl) {
    return NextResponse.json({ error: "userId and videoUrl required" }, { status: 400 });
  }

  const video = await db.video.findFirst({where:{userId,url:videoUrl},select:{id:true}});
  if (!video) return NextResponse.json({error:"Video not found"},{status:404});
  // 1️⃣ Insert job into DB
  const result = await db.videoJob.create({
    data: {
      videoId: video.id,
      status: "pending",
    },
  });

  // 2️⃣ Return job ID immediately
  return NextResponse.json({ success: true, jobId: result.id });
}
