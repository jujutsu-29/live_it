import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { routeChatReply } from "@/lib/chat/aggregator"
import { MAX_REPLY_MESSAGE_LENGTH } from "@/lib/chat/sanitize"
import type { ChatAccountCredential, ChatDestinationRecord } from "@/lib/chat/types"
import { decrypt } from "@/lib/stream-key"
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube"

export const dynamic = "force-dynamic"

const CHAT_OAUTH_PROVIDERS = [YOUTUBE_OAUTH_PROVIDER, "youtube", "google", "twitch", "twitch-live"]

const replyPayloadSchema = z.object({
  destinationId: z.string().trim().min(1, "Destination ID is required").max(128),
  message: z
    .string()
    .trim()
    .min(1, "Reply message cannot be empty")
    .max(MAX_REPLY_MESSAGE_LENGTH, `Reply must be ${MAX_REPLY_MESSAGE_LENGTH} characters or fewer`),
  liveChatId: z.string().trim().max(256).optional(),
})

async function tryDecryptToken(raw: string | null): Promise<string | null> {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const decrypted = (await decrypt(trimmed)).trim()
    return decrypted || null
  } catch {
    return trimmed
  }
}

export async function POST(request: Request) {
  const userId = (await auth())?.user?.id
  if (!userId) {
    return NextResponse.json(
      {
        ok: false,
        canReply: false,
        code: "unauthorized",
        error: "Unauthorized",
      },
      { status: 401 },
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = replyPayloadSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return NextResponse.json(
      {
        ok: false,
        canReply: false,
        code: "invalid_request",
        error: issue?.message ?? "Invalid reply payload.",
      },
      { status: 400 },
    )
  }

  const { destinationId, message, liveChatId } = parsed.data

  try {
    // Strict account isolation: query ONLY the authenticated user's destination & OAuth accounts.
    const [destRow, accountRows] = await Promise.all([
      db.streamDestination.findFirst({
        where: {
          id: destinationId,
          userId,
        },
        select: {
          id: true,
          userId: true,
          platform: true,
          label: true,
          isEnabled: true,
        },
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

    const destinations: ChatDestinationRecord[] = destRow
      ? [
          {
            id: destRow.id,
            userId: destRow.userId,
            platform: destRow.platform,
            label: destRow.label,
            isEnabled: destRow.isEnabled,
          },
        ]
      : []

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

    const result = await routeChatReply({
      userId,
      destinationId,
      message,
      liveChatId,
      destinations,
      accounts,
    })

    const headers: Record<string, string> = { "Cache-Control": "no-store" }
    if (result.status === 429 && result.retryAfterMs) {
      headers["Retry-After"] = String(Math.ceil(result.retryAfterMs / 1000))
    }

    return NextResponse.json(result, {
      status: result.status,
      headers,
    })
  } catch (error) {
    console.error("[api/chat/reply] Failed to route chat reply:", error)
    return NextResponse.json(
      {
        ok: false,
        destinationId,
        canReply: false,
        code: "provider_error",
        error: "Unable to send reply right now.",
      },
      { status: 503 },
    )
  }
}
