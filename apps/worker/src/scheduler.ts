import { db, decrypt } from "@liveit/db";
import { addStreamJob } from "./queue.js";

export async function dispatchDue(now = new Date()) {
  const due = await db.broadcast.findMany({
    where: {
      status: "scheduled",
      OR: [{ eventState: null }, { eventState: "ready" }],
      startsAt: { lte: new Date(+now + 60000) },
    },
    orderBy: { startsAt: "asc" },
    take: 50,
  });
  for (const booking of due) {
    const { id, userId, videoId, channelId } = booking;
    // Cancellation and competing workers use the same conditional transition.
    const claim = await db.broadcast.updateMany({
      where: { id, status: "scheduled" },
      data: { status: "preparing" },
    });
    if (!claim.count) continue;
    try {
      if (now.getTime() - booking.startsAt.getTime() > 60000)
        throw Error("Missed start");
      const video = await db.video.findFirst({
        where: {
          id: videoId,
          userId,
          status: { not: "deleted" },
          user: {
            accounts: {
              some: { provider: "youtube-live", providerAccountId: channelId },
            },
          },
        },
        select: { s3Key: true, user: { select: { streamKey: true } } },
      });
      if (
        !video?.s3Key?.startsWith("uploads/" + userId + "/sg-") ||
        !video.user.streamKey
      )
        throw Error("Source unavailable");
      const keys: string[] = [];
      for (const track of booking.tracks ?? []) {
        const item = await db.video.findFirst({
          where: { id: track, userId, status: { not: "deleted" } },
          select: { s3Key: true },
        });
        if (!item?.s3Key?.startsWith("uploads/" + userId + "/sg-"))
          throw Error("Missing track");
        keys.push(item.s3Key);
      }
      const streamKey = await decrypt(
        booking.eventState ? (booking.eventKey ?? "") : video.user.streamKey,
      );
      if (
        !/^[A-Za-z0-9_-]{10,200}$/.test(streamKey) ||
        !addStreamJob({
          id: videoId,
          userId,
          s3Key: video.s3Key,
          streamKey,
          broadcastId: id,
          startsAt: booking.startsAt,
          keys,
          endsAt: booking.endsAt,
        })
      )
        throw Error("Cannot start");
    } catch {
      await db.broadcast.updateMany({
        where: { id, status: "preparing" },
        data: { status: "failed" },
      });
    }
  }
}

export async function pollSchedule() {
  try {
    await dispatchDue();
  } catch {
    console.error("Schedule polling failed");
  } finally {
    setTimeout(pollSchedule, 1000);
  }
}
