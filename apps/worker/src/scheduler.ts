import { db, decrypt } from "@liveit/db";
import { preparationTime } from "./media.js";
import { addStreamJob } from "./queue.js";

export async function dispatchDue(now = new Date()) {
  const due = await db.broadcast.findMany({
    where: {
      status: "scheduled",
      AND: [
        { OR: [{ eventState: null }, { eventState: "ready" }] },
        {
          OR: [
            { prepareAt: { lte: now } },
            { startsAt: { lte: new Date(+now + 60000) } },
          ],
        },
      ],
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
      const keys = await ownedKeys(userId, booking.tracks ?? []);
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

async function ownedKeys(userId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await db.video.findMany({
    where: { id: { in: ids }, userId, status: { not: "deleted" } },
    select: { id: true, s3Key: true },
  });
  const map = new Map(rows.map((v) => [v.id, v.s3Key]));
  return ids.map((id) => {
    const key = map.get(id);
    if (!key?.startsWith("uploads/" + userId + "/sg-"))
      throw Error("Unavailable media");
    return key;
  });
}

// Keep storage lookups off the one-second dispatch path.
export async function planUpcoming(now = new Date()) {
  const bookings = await db.broadcast.findMany({
    where: {
      status: "scheduled",
      prepareAt: null,
      startsAt: { lte: new Date(+now + 86400000) },
    },
    select: {
      id: true,
      userId: true,
      videoId: true,
      tracks: true,
      startsAt: true,
    },
    orderBy: { startsAt: "asc" },
    take: 20,
  });
  for (const { id, userId, videoId, tracks, startsAt } of bookings) {
    let prepareAt: Date;
    try {
      const keys = await ownedKeys(userId, [videoId, ...tracks]);
      prepareAt = await preparationTime(keys, startsAt);
    } catch {
      // Recheck inaccessible objects in the download path with a conservative lead.
      prepareAt = new Date(+startsAt - 3600000);
    }
    await db.broadcast.updateMany({
      where: { id, status: "scheduled", prepareAt: null },
      data: { prepareAt },
    });
  }
  return bookings.length;
}

export async function pollPlans() {
  let delay = 30000;
  try {
    if ((await planUpcoming()) === 20) delay = 1000;
  } catch {
    console.error("Media planning failed");
  } finally {
    setTimeout(pollPlans, delay);
  }
}
