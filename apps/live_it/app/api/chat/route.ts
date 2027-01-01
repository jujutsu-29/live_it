import { NextResponse, type NextRequest } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import { aggregateUnifiedChat } from "@/lib/chat/aggregator"
import type { ChatAccountCredential, ChatDestinationRecord } from "@/lib/chat/types"
import { decrypt } from "@/lib/stream-key"
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube"

export const dynamic = "force-dynamic"

const CHAT_OAUTH_PROVIDERS = [YOUTUBE_OAUTH_PROVIDER, "youtube", "google", "twitch", "twitch-live"]

async function tryDecryptToken(raw: string | null): Promise<string | null> {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const decrypted = (await decrypt(trimmed)).trim()
    return decrypted || null
  } catch {
    // Fallback for legacy/unencrypted OAuth tokens (e.g. standard NextAuth Google provider)
    return trimmed
  }
}

function parseQueryRecord(raw: string | null): Record<string, string> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === "string" && typeof v === "string" && k.length <= 128 && v.length <= 512) {
        out[k] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

export async function GET(request: NextRequest) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const [destRows, accountRows] = await Promise.all([
      db.streamDestination.findMany({
        where: {
          userId,
          platform: { in: ["youtube", "twitch"] },
        },
        select: {
          id: true,
          userId: true,
          platform: true,
          label: true,
          isEnabled: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      db.account.findMany({
        where: {
          userId,
          provider: { in: CHAT_OAUTH_PROVIDERS },
        },
        select: {
          userId: true,
          provider: true,
          providerAccountId: true,
          access_token: true,
          refresh_token: true,
          expires_at: true,
          scope: true,
        },
      }),
    ])

    const destinations: ChatDestinationRecord[] = destRows.map((row) => ({
      id: row.id,
      userId: row.userId,
      platform: row.platform,
      label: row.label,
      isEnabled: row.isEnabled,
    }))

    const accounts: ChatAccountCredential[] = await Promise.all(
      accountRows.map(async (acc) => ({
        userId: acc.userId,
        provider: acc.provider,
        providerAccountId: acc.providerAccountId,
        accessToken: await tryDecryptToken(acc.access_token),
        refreshToken: await tryDecryptToken(acc.refresh_token),
        expiresAt: acc.expires_at ?? null,
        scope: acc.scope ?? null,
      })),
    )

    const { searchParams } = request.nextUrl
    const cursors = parseQueryRecord(searchParams.get("cursors"))
    const liveChatIds = parseQueryRecord(searchParams.get("liveChatIds"))

    const feed = await aggregateUnifiedChat({
      userId,
      destinations,
      accounts,
      cursors,
      liveChatIds,
    })

    return NextResponse.json(feed, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    })
  } catch (error) {
    console.error("[api/chat] Failed to aggregate live chat:", error)
    return NextResponse.json(
      { error: "Unified live chat is temporarily unavailable." },
      { status: 503 },
    )
  }
}
