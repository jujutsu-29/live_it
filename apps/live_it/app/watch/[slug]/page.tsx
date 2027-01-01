import { notFound } from "next/navigation"
import { db } from "@liveit/db"
import {
  getGrowthUserPlanDelegate,
  getSharePageDelegate,
  getStreamReminderDelegate,
  normalizeSlug,
  shouldShowBranding,
} from "@/lib/growth/share-page"
import { resolvePlanIdFromRecord } from "@/lib/growth/plans"
import { WatchCountdownCard } from "@/components/watch-countdown-card"

export const dynamic = "force-dynamic"

export default async function WatchPage({
  params,
}: {
  params: { slug: string }
}) {
  const slug = normalizeSlug(params.slug ?? "")
  if (!slug) {
    notFound()
  }

  const sharePages = getSharePageDelegate(db)
  if (!sharePages) {
    notFound()
  }

  const page = await sharePages.findFirst({
    where: { slug, isPublished: true },
  })

  if (!page) {
    notFound()
  }

  const reminders = getStreamReminderDelegate(db)
  const userDelegate = getGrowthUserPlanDelegate(db)

  const [, reminderCount, ownerRecord] = await Promise.all([
    sharePages
      .update({
        where: { id: page.id },
        data: { viewCount: { increment: 1 } },
      })
      .catch(() => null),
    reminders
      ? reminders.count({ where: { sharePageId: page.id } }).catch(() => 0)
      : Promise.resolve(page.reminderCount ?? 0),
    userDelegate
      ? userDelegate
          .findUnique({ where: { id: page.userId }, select: { id: true } })
          .catch(() => null)
      : Promise.resolve(null),
  ])

  const ownerPlanId = resolvePlanIdFromRecord(ownerRecord)
  const showBranding = shouldShowBranding(page, ownerPlanId)

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <WatchCountdownCard
        slug={page.slug}
        title={page.title}
        description={page.description ?? ""}
        scheduledAt={page.scheduledAt.toISOString()}
        durationMinutes={page.durationMinutes}
        streamUrl={page.streamUrl}
        initialReminderCount={reminderCount}
        showBranding={showBranding}
      />
    </main>
  )
}
