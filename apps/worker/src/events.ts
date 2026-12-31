import { db, decrypt, encrypt } from "@liveit/db";

async function tokenFor(userId: string, channelId: string) {
  const account = await db.account.findFirst({
    where: { userId, provider: "youtube-live", providerAccountId: channelId },
  });
  if (!account) throw Error("Reconnect YouTube");
  if (
    account.access_token &&
    account.expires_at &&
    account.expires_at > Date.now() / 1000 + 120
  )
    return decrypt(account.access_token);
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!account.refresh_token || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET)
    throw Error("Refresh unavailable");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: await decrypt(account.refresh_token),
    }),
  });
  if (!response.ok) throw Error("Refresh failed");
  const data = await response.json();
  if (!data.access_token) throw Error("Refresh failed");
  await db.account.updateMany({
    where: { userId, provider: "youtube-live", providerAccountId: channelId },
    data: {
      access_token: await encrypt(data.access_token),
      expires_at: Math.floor(Date.now() / 1000) + data.expires_in,
    },
  });
  return data.access_token as string;
}

const api = "https://www.googleapis.com/youtube/v3/";
async function remove(token: string, id: string) {
  const response = await fetch(
    api + "liveBroadcasts?id=" + encodeURIComponent(id),
    {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok && response.status !== 404)
    throw Error("Event cleanup failed");
}

export async function createEvent(
  token: string,
  settings: {
    title: string;
    description: string;
    privacy: string;
    thumbnail: string | null;
  },
  startsAt: Date,
  endsAt: Date | null,
) {
  const headers = { Authorization: "Bearer " + token };
  async function post(path: string, body?: object) {
    const response = await fetch(api + path, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("YouTube setup failed");
    return response.json();
  }
  const { title, description, privacy, thumbnail } = settings;
  const event = await post(
    "liveBroadcasts?part=snippet,status,contentDetails",
    {
      snippet: {
        title,
        description,
        scheduledStartTime: startsAt,
        scheduledEndTime: endsAt,
      },
      status: { privacyStatus: privacy },
      contentDetails: {
        enableAutoStart: true,
        enableAutoStop: true,
        monitorStream: { enableMonitorStream: false },
      },
    },
  );
  if (!event.id) throw Error("Missing broadcast");
  const id = encodeURIComponent(event.id);
  try {
    const stream = await post("liveStreams?part=snippet,cdn,contentDetails", {
      snippet: { title },
      cdn: {
        ingestionType: "rtmp",
        resolution: "variable",
        frameRate: "variable",
      },
      contentDetails: { isReusable: false },
    });
    const key = stream.cdn?.ingestionInfo?.streamName;
    if (!stream.id || !key) throw Error("Missing stream");
    await post(
      "liveBroadcasts/bind?part=id,contentDetails&id=" +
        id +
        "&streamId=" +
        encodeURIComponent(stream.id),
    );
    if (thumbnail) {
      const response = await fetch(
        "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=" +
          id,
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": thumbnail.slice(5, thumbnail.indexOf(";")),
          },
          body: Buffer.from(thumbnail.split(",")[1]!, "base64"),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) throw Error("Thumbnail failed");
    }
    return { youtubeId: event.id as string, eventKey: await encrypt(key) };
  } catch (e) {
    await remove(token, event.id);
    throw e;
  }
}

export async function processEvent() {
  const row = await db.broadcast.findFirst({
    where: {
      OR: [
        { status: "scheduled", eventState: "pending" },
        { status: "cancelled", eventState: "ready" },
      ],
    },
    orderBy: { startsAt: "asc" },
    include: { settings: true },
  });
  if (!row) return;
  const { id, status, eventState, userId, channelId } = row;
  const claim = await db.broadcast.updateMany({
    where: { id, status, eventState },
    data: { eventState: "working" },
  });
  if (!claim.count) return;
  try {
    const token = await tokenFor(userId, channelId);
    if (status === "cancelled") {
      if (row.youtubeId) await remove(token, row.youtubeId);
      await db.broadcast.update({
        where: { id },
        data: { eventState: "removed", eventKey: null, youtubeId: null },
      });
      return;
    }
    if (!row.settings || row.startsAt <= new Date())
      throw Error("Invalid booking");
    const event = await createEvent(
      token,
      row.settings,
      row.startsAt,
      row.endsAt,
    );
    // If cancelled during creation the next pass removes the new YouTube event.
    await db.broadcast.update({
      where: { id },
      data: { ...event, eventState: "ready" },
    });
  } catch {
    await db.broadcast.updateMany({
      where: { id, status: "scheduled" },
      data: { eventState: "failed", status: "failed" },
    });
    await db.broadcast.updateMany({
      where: { id, status: "cancelled" },
      data: { eventState: "cleanup failed" },
    });
    console.error(
      "Check YouTube authorization, event setup and quota for booking",
      id,
    );
  }
}
export async function pollEvents() {
  try {
    await processEvent();
  } catch {
    console.error("Event polling failed");
  } finally {
    setTimeout(pollEvents, 2000);
  }
}
