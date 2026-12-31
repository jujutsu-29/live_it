import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { fetchVideos } from "@/lib/actions/videos";

export async function GET() {
  const user = (await auth())?.user;
  if (!user?.id) return NextResponse.json({error:"Unauthorized"},{status:401});
  try {return NextResponse.json(await fetchVideos(user.id))}
  catch {return NextResponse.json({error:"Library unavailable"},{status:503})}
}
