import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { KICK_OAUTH_PROVIDER } from "@/lib/kick"

export const dynamic = "force-dynamic"

export async function POST() {
  const session = await auth()
  const userId = session?.user?.id

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  await db.account.deleteMany({
    where: {
      userId,
      provider: KICK_OAUTH_PROVIDER,
    },
  })

  return NextResponse.json({ disconnected: true })
}
