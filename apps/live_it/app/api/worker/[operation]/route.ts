import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@liveit/db";
import { decrypt } from "@/lib/stream-key";
import { workerRequest } from "@/lib/worker-client";
export const runtime = "nodejs";

export async function POST(req: Request, {params}: {params:{operation:string}}) {
  const op = params.operation;
  if (!["start-stream", "stop-stream", "delete-video"].includes(op))
    return NextResponse.json({error:"Unknown operation"},{status:404});
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({error:"Unauthorized"},{status:401});
  try {
    const {id} = await req.json();
    if (typeof id !== "string" || !id) return NextResponse.json({error:"Invalid video"},{status:400});
    const video = await db.video.findFirst({where:{id,userId},select:{id:true,s3Key:true}});
    if (!video) return NextResponse.json({error:"Video not found"},{status:404});
    let payload: Record<string,unknown>={id,userId};
    if (op === "start-stream") {
      const user=await db.user.findUnique({where:{id:userId},select:{streamKey:true}});
      const streamKey=user?.streamKey ? await decrypt(user.streamKey) : "";
      if (!video.s3Key || !streamKey) return NextResponse.json({error:"Set your stream key and upload a video first"},{status:400});
      payload={...payload,streamKey};
    }
    const result=await workerRequest("/"+op,payload);
    return NextResponse.json(result.data,{status:result.status});
  } catch {
    return NextResponse.json({error:"Worker request failed"},{status:502});
  }
}
