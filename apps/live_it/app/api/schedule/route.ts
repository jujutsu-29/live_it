import { db, decrypt } from "@liveit/db";
import { auth } from "@/lib/auth";
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube";

const error = (error: string, status = 400) =>
  Response.json({ error }, { status });
const fields = {
  id: true,
  videoId: true,
  channelId: true,
  startsAt: true,
  endsAt: true,
  status: true,
} as const;

async function options(userId: string) {
  const [videos, user] = await Promise.all([
    db.video.findMany({
      where: {
        userId,
        s3Key: { startsWith: "uploads/" + userId + "/sg-" },
        status: { not: "deleted" },
      },
      select: { id: true, title: true, status: true },
    }),
    db.user.findUnique({
      where: { id: userId },
      select: {
        youtubeUserName: true,
        streamKey: true,
        accounts: {
          where: { provider: YOUTUBE_OAUTH_PROVIDER },
          select: { providerAccountId: true },
        },
      },
    }),
  ]);
  const channelId = user?.accounts[0]?.providerAccountId;
  const connected =
    channelId &&
    user?.streamKey &&
    /^[A-Za-z0-9_-]{10,200}$/.test(await decrypt(user.streamKey));
  return {
    videos,
    channel: connected
      ? { id: channelId, name: user.youtubeUserName || channelId }
      : null,
  };
}

export async function GET() {
  const userId = (await auth())?.user?.id;
  if (!userId) return error("Sign in to schedule a stream.", 401);
  const bookings = await db.broadcast.findMany({
    where: {
      userId,
      status: { in: ["scheduled", "starting", "streaming", "failed"] },
    },
    orderBy: { startsAt: "asc" },
    select: fields,
  });
  return Response.json({ ...(await options(userId)), bookings });
}

export async function POST(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return error("Sign in to schedule a stream.", 401);
  const {
    videoId,
    channelId,
    startsAt: iso,
    endsAt: end,
  } = (await req.json().catch(() => null)) ?? {};
  if (typeof videoId !== "string" || typeof channelId !== "string")
    return error("Choose a video and YouTube channel.");
  const startsAt = new Date(typeof iso === "string" ? iso : NaN);
  if (
    typeof iso !== "string" ||
    !Number.isFinite(startsAt.getTime()) ||
    startsAt.toISOString() !== iso
  )
    return error("Choose a valid time in your time zone.");
  const endsAt = new Date(typeof end === "string" ? end : NaN);
  if (
    !Number.isFinite(+endsAt) ||
    endsAt.toISOString() !== end ||
    endsAt <= startsAt
  )
    return error("Choose an end time after the start.");
  const lookup = () =>
    db.broadcast.findUnique({
      where: { userId_startsAt: { userId, startsAt } },
      select: fields,
    });
  function replay(row: NonNullable<Awaited<ReturnType<typeof lookup>>>) {
    return row.endsAt?.getTime() === +endsAt &&
      row.videoId === videoId &&
      row.channelId === channelId
      ? Response.json(row)
      : error("That time is already booked. Choose another time.", 409);
  }
  const existing = await lookup();
  if (existing) return replay(existing);
  if (startsAt.getTime() <= Date.now())
    return error("Choose a future start time.");
  const { videos, channel } = await options(userId);
  if (!channel || channel.id !== channelId)
    return error("Reconnect your YouTube channel in Profile.");
  if (!videos.some((v) => v.id === videoId))
    return error("Choose an uploaded video from your library.");
  try {
    const booking = await db.$transaction(async (tx) => {
      // Serialize overlapping reservations for this creator, including concurrent requests.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      const conflict = await tx.broadcast.findFirst({
        where: {
          userId,
          status: { in: ["scheduled", "starting", "streaming"] },
          startsAt: { lt: endsAt },
          OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }],
        },
      });
      if (conflict) return null;
      return tx.broadcast.create({
        data: { userId, videoId, channelId, startsAt, endsAt },
        select: fields,
      });
    });
    if (!booking) {
      const winner = await lookup();
      return winner
        ? replay(winner)
        : error("This overlaps another broadcast.", 409);
    }
    return Response.json(booking, { status: 201 });
  } catch (e) {
    if ((e as { code?: string }).code !== "P2002") throw e;
    const winner = await lookup();
    return winner
      ? replay(winner)
      : error("Choose a different start time.", 409);
  }
}

export async function DELETE(req: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return error("Sign in to cancel.", 401);
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return error("Choose a booking.");
  const result = await db.broadcast.updateMany({
    where: { id, userId, status: "scheduled" },
    data: { status: "cancelled" },
  });
  if (!result.count)
    return error(
      "Booking is no longer pending. Check your video library.",
      409,
    );
  return Response.json({ status: "cancelled" });
}
