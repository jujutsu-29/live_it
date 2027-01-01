import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { TWITCH_OAUTH_PROVIDER } from "@/lib/twitch"

export const dynamic = "force-dynamic"

export async function POST() {
  const session = await auth()

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    await db.account.deleteMany({
      where: {
        userId: session.user.id,
        provider: TWITCH_OAUTH_PROVIDER,
      },
    })

    return NextResponse.json({ disconnected: true })
  } catch (error) {
    console.error("[twitch-oauth/disconnect] Failed to disconnect Twitch channel", {
      message: error instanceof Error ? error.message : "Unknown error",
    })
    return NextResponse.json(
      { error: "Failed to disconnect Twitch channel" },
      { status: 500 },
    )
  }
}
