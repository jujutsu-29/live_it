import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { workerRequest } from "@/lib/worker-client";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  if (!(await auth())?.user?.id) return NextResponse.json({error:"Unauthorized"},{status:401});
  try {
    const r=await workerRequest("/health",{});
    return NextResponse.json({connected:r.status===200 && r.data.ready===true},{status:r.status===200?200:503});
  }catch{return NextResponse.json({connected:false},{status:503});}
}
