import { db, decrypt } from "@liveit/db";
import { auth } from "@/lib/auth";
import { YOUTUBE_OAUTH_PROVIDER } from "@/lib/youtube";

const error = (error: string, status = 400) =>
  Response.json({ error }, { status });
const fields = {
  id: true,
  videoId: true,
  youtubeId: true,
  eventState: true,
  settings: { select: { title: true, privacy: true } },
  tracks: true,
  channelId: true,
  startsAt: true,
  seriesId: true,
  repeatRule: true,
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
      status: {
        in: ["scheduled", "preparing", "starting", "streaming", "failed"],
      },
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
    tracks = [],
    title,
    description = "",
    privacy = "private",
    thumbnail = null,
    channelId,
    startsAt: iso,
    endsAt: end,
    repeat = "once",
    count = 1,
    zone = "UTC",
  } = (await req.json().catch(() => null)) ?? {};
  if (typeof videoId !== "string" || typeof channelId !== "string")
    return error("Choose a video and YouTube channel.");
  if (
    !Array.isArray(tracks) ||
    tracks.length > 199 ||
    tracks.some((id) => typeof id !== "string")
  )
    return error("Choose up to 200 videos.");
  if (
    typeof title !== "string" ||
    !title.trim() ||
    title.length > 100 ||
    typeof description !== "string" ||
    description.length > 5000 ||
    /[<>]/.test(title + description) ||
    !["private", "public", "unlisted"].includes(privacy)
  )
    return error(
      "Check the event title, description and visibility. Angle brackets are not allowed.",
    );
  if (thumbnail !== null) {
    if (
      typeof thumbnail !== "string" ||
      thumbnail.length > 2800000 ||
      !/^data:image\/(png|jpeg);base64,[a-z0-9+/]+=*$/i.test(thumbnail)
    )
      return error("Choose a PNG or JPEG thumbnail up to 2 MB.");
    const bytes = Buffer.from(thumbnail.split(",")[1]!, "base64");
    if (
      bytes.length > 2097152 ||
      !(thumbnail.startsWith("data:image/png;")
        ? bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        : bytes[0] === 255 && bytes[1] === 216)
    )
      return error("Invalid thumbnail.");
  }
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
  if (
    !["once", "daily", "weekly"].includes(repeat) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 52 ||
    (repeat === "once") !== (count === 1) ||
    typeof zone !== "string"
  )
    return error("Choose 2 to 52 daily or weekly broadcasts.");
  const repeatRule = count === 1 ? null : [repeat, count, zone].join(" ");
  const windows = [{ startsAt, endsAt }];
  if (count > 1) {
    try {
      const fmt = new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        dateStyle: "short",
        timeStyle: "medium",
      });
      // Compare wall-clock components as UTC to correct for changes in the zone offset.
      const wall = (d: Date) =>
        Date.parse(fmt.format(d).replace(" ", "T") + "Z") +
        d.getUTCMilliseconds();
      function shift(d: Date, n: number) {
        const delta = n * (repeat === "daily" ? 1 : 7) * 86400000;
        const target = wall(d) + delta;
        let result = new Date(+d + delta);
        for (let i = 0; i < 3 && wall(result) !== target; i++)
          result = new Date(+result + target - wall(result));
        if (wall(result) !== target) throw Error();
        return result;
      }
      for (let i = 1; i < count; i++) {
        const start = shift(startsAt, i),
          endTime = shift(endsAt, i);
        if (start < windows[i - 1]!.endsAt || endTime <= start)
          return error("Repeated broadcasts overlap. Shorten the duration.");
        windows.push({ startsAt: start, endsAt: endTime });
      }
    } catch {
      return error(
        "Check the time zone or choose a time outside daylight saving changes.",
      );
    }
  }
  const lookup = () =>
    db.broadcast.findUnique({
      where: { userId_startsAt: { userId, startsAt } },
      select: { ...fields, settings: true },
    });
  function replay(row: NonNullable<Awaited<ReturnType<typeof lookup>>>) {
    if (
      row.settings &&
      (row.settings.title !== title.trim() ||
        row.settings.description !== description ||
        row.settings.privacy !== privacy ||
        row.settings.thumbnail !== thumbnail)
    )
      return error("A different YouTube event is booked at this time.", 409);
    return (row.repeatRule ?? null) === repeatRule &&
      row.endsAt?.getTime() === +endsAt &&
      JSON.stringify(row.tracks ?? []) === JSON.stringify(tracks) &&
      row.videoId === videoId &&
      row.channelId === channelId
      ? Response.json({
          ...row,
          settings: row.settings
            ? { title: row.settings.title, privacy: row.settings.privacy }
            : null,
        })
      : error("That time is already booked. Choose another time.", 409);
  }
  const existing = await lookup();
  if (existing) return replay(existing);
  if (startsAt.getTime() < Date.now() + 90000)
    return error("Allow at least 90 seconds for YouTube setup.");
  const { videos, channel } = await options(userId);
  if (!channel || channel.id !== channelId)
    return error("Reconnect your YouTube channel in Profile.");
  if (![videoId, ...tracks].every((id) => videos.some((v) => v.id === id)))
    return error("Choose an uploaded video from your library.");
  try {
    const booking = await db.$transaction(async (tx) => {
      // Serialize overlapping reservations for this creator, including concurrent requests.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      for (const { startsAt, endsAt } of windows) {
        const conflict = await tx.broadcast.findFirst({
          where: {
            userId,
            status: { in: ["scheduled", "preparing", "starting", "streaming"] },
            startsAt: { lt: endsAt },
            OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }],
          },
        });
        if (conflict) return null;
      }
      const { id: settingsId } = await tx.eventSettings.create({
        data: { title: title.trim(), description, privacy, thumbnail },
      });
      const seriesId = count > 1 ? crypto.randomUUID() : null;
      if (seriesId)
        await tx.broadcast.createMany({
          data: windows.slice(1).map((window) => ({
            userId,
            videoId,
            tracks,
            settingsId,
            eventState: "pending",
            channelId,
            ...window,
            repeatRule,
            seriesId,
          })),
        });
      return tx.broadcast.create({
        data: {
          userId,
          videoId,
          tracks,
          settingsId,
          eventState: "pending",
          channelId,
          startsAt,
          endsAt,
          seriesId,
          repeatRule,
        },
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
    where: {
      ...(new URL(req.url).searchParams.has("series")
        ? { seriesId: id }
        : { id }),
      userId,
      status: { in: ["scheduled", "preparing"] },
    },
    data: { status: "cancelled" },
  });
  if (!result.count)
    return error(
      "Booking is no longer pending. Check your video library.",
      409,
    );
  return Response.json({ status: "cancelled" });
}
