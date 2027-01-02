import { NextResponse } from "next/server"
import { db } from "@liveit/db"
import { auth } from "@/lib/auth"
import {
  createPrismaBillingStore,
  resolveEffectiveUserQuotas,
} from "@/lib/billing/subscriptions"
import {
  createPrismaChannelQuotaStore,
  getChannelQuotaStatus,
} from "@/lib/channel-quotas"
import { getDecryptedUserStreamKey } from "@/lib/stream-key"
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const session = await auth()
    const userId = session?.user?.id

    if (!userId) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      )
    }

    const [effectiveQuotas, youtubeAccount, streamKey] = await Promise.all([
      resolveEffectiveUserQuotas(userId, createPrismaBillingStore(db)),
      db.account.findFirst({
        where: { userId, provider: YOUTUBE_OAUTH_PROVIDER },
        select: { providerAccountId: true },
      }),
      getDecryptedUserStreamKey(userId).catch(() => null),
    ])

    const status = await getChannelQuotaStatus({
      userId,
      youtubeChannelId: youtubeAccount?.providerAccountId ?? null,
      rawStreamKey: streamKey,
      planId: effectiveQuotas.planId,
      store: createPrismaChannelQuotaStore(db),
    })

    return NextResponse.json(
      {
        ...status,
        planId: effectiveQuotas.planId,
        planName: effectiveQuotas.planName,
        isPaidActive: effectiveQuotas.isPaidActive,
        maxConcurrentChannels: effectiveQuotas.maxConcurrentChannels,
        maxMultistreamDestinations: effectiveQuotas.maxMultistreamDestinations,
        maxVideos: effectiveQuotas.maxVideos,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    )
  } catch (error) {
    console.error("Quota status route error:", error)
    return NextResponse.json(
      { error: "Unable to load streaming quota status." },
      { status: 500 },
    )
  }
}
