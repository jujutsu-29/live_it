import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@liveit/db";
import { POST as start } from "../../start-stream/route";
import type {NextRequest} from "next/server";
import { workerRequest } from "@/lib/worker-client";
export const runtime = "nodejs";

export async function POST(req: NextRequest, {params}: {params:{operation:string}}) {
  const op = params.operation;
  if (!["start-stream", "stop-stream", "delete-video"].includes(op))
    return NextResponse.json({error:"Unknown operation"},{status:404});
  if(op==="start-stream")return start(req);
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({error:"Unauthorized"},{status:401});
  try {
    const {id} = await req.json();
    if (typeof id !== "string" || !id) return NextResponse.json({error:"Invalid video"},{status:400});
    const video = await db.video.findFirst({where:{id,userId},select:{id:true,s3Key:true}});
    if (!video) return NextResponse.json({error:"Video not found"},{status:404});
    const payload={id,userId};
    const result=await workerRequest("/"+op,payload);
    return NextResponse.json(result.data,{status:result.status});
  } catch {
    return NextResponse.json({error:"Worker request failed"},{status:502});
  }
}
