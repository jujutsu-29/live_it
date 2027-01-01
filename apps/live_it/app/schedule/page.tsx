"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { AuthGuard } from "@/components/auth-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

type Booking = {
  id: string;
  startsAt: string;
  seriesId: string | null;
  repeatRule: string | null;
  endsAt: string | null;
  status: string;
  videoId: string;
  youtubeId: string | null;
  eventState: string | null;
  settings: { title: string; privacy: string } | null;
  tracks: string[];
  channelId: string;
};
type Options = {
  videos: { id: string; title: string }[];
  channel: { id: string; name: string } | null;
  bookings: Booking[];
};
async function request(init?: RequestInit, path = "") {
  const response = await fetch("/api/schedule" + path, {
    cache: "no-store",
    ...init,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(
      data?.error || "Could not verify the booking. Refresh and try again.",
    );
  return data;
}

function Schedule() {
  const [data, setData] = useState<Options>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [tracks, setTracks] = useState([""]);
  const [saved, setSaved] = useState<
    { id: string; name: string; items: { video: { id: string } }[] }[]
  >([]);
  useEffect(() => {
    void fetch("/api/playlists")
      .then((r) => (r.ok ? r.json() : null))
      .then((x) => setSaved(x?.playlists ?? []))
      .catch(() => {});
  }, []);
  const [repeat, setRepeat] = useState("once");
  const [end, setEnd] = useState("");
  const [time, setTime] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = () =>
      request()
        .then((result) => {
          if (active) setData(result);
        })
        .catch((e) => {
          if (active) setMessage(e.message);
        });
    if (!data) void refresh();
    const timer = setInterval(() => {
      if (!busy) void refresh();
    }, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [busy, !!data]);
  async function submit(body?: object, id?: string, series = false) {
    setBusy(true);
    setMessage("");
    try {
      const result = body
        ? await request({
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        : await request(
            { method: "DELETE" },
            "?id=" + encodeURIComponent(id!) + (series ? "&series=1" : ""),
          );
      setMessage(
        body
          ? "Booking " + result.id + " - " + result.status
          : "Booking cancelled",
      );
      setData(await request());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Please retry.");
    } finally {
      setBusy(false);
    }
  }
  const date = new Date(time);
  const valid = Number.isFinite(date.getTime());
  const format = (d: Date) =>
    d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "long" });
  return (
    <div className="max-w-xl space-y-5">
      {message && (
        <p role="alert" className="font-medium">
          {message}
        </p>
      )}
      {!data && !message && <p>Loading broadcasts...</p>}
      {data?.bookings.map((latest) => (
        <Card key={latest.id} className="p-5 space-y-2" role="status">
          <h2 className="font-semibold capitalize">
            {latest.status === "scheduled"
              ? "Booking confirmed"
              : latest.status}
          </h2>
          {latest.settings && (
            <p>
              {latest.settings.title} ({latest.settings.privacy}) / YouTube
              setup: {latest.eventState}
            </p>
          )}
          {latest.youtubeId && (
            <a
              className="underline"
              href={
                "https://www.youtube.com/watch?v=" +
                encodeURIComponent(latest.youtubeId)
              }
              target="_blank"
              rel="noreferrer"
            >
              View event on YouTube
            </a>
          )}
          <p>
            {data?.videos.find((v) => v.id === latest.videoId)?.title ||
              "Unavailable video"}{" "}
            {latest.tracks.length > 0 &&
              " + " + latest.tracks.length + " more videos "}
            on YouTube (
            {data?.channel?.id === latest.channelId
              ? data.channel.name
              : latest.channelId}
            )
          </p>
          <p>
            {format(new Date(latest.startsAt))}
            {latest.endsAt && " to " + format(new Date(latest.endsAt))}
          </p>
          <p className="text-xs text-muted-foreground">
            Booking {latest.id} {latest.repeatRule}
          </p>
          {["scheduled", "preparing"].includes(latest.status) && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => submit(undefined, latest.id)}
            >
              Cancel booking
            </Button>
          )}
          {latest.seriesId &&
            ["scheduled", "preparing"].includes(latest.status) && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => submit(undefined, latest.seriesId!, true)}
              >
                Cancel remaining series
              </Button>
            )}
          {latest.status === "failed" && (
            <p>
              Check your channel and video, stop any other stream and choose a
              new time.
            </p>
          )}
        </Card>
      ))}
      {data && (
        <Card className="p-5">
          {!data.channel ? (
            <Link className="underline" href="/profile">
              Connect YouTube in Profile
            </Link>
          ) : !data.videos.length ? (
            <Link className="underline" href="/video-library">
              Upload a video first
            </Link>
          ) : (
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                if (
                  !valid ||
                  date.getTime() <= Date.now() ||
                  date.getHours() !== Number(time.slice(11, 13)) ||
                  !Number.isFinite(+new Date(end)) ||
                  new Date(end).getHours() !== Number(end.slice(11, 13))
                ) {
                  setMessage("Choose a valid future local time.");
                  return;
                }
                const form = new FormData(event.currentTarget);
                void submit({
                  title: form.get("title"),
                  description: form.get("description"),
                  privacy: form.get("privacy"),
                  thumbnail,
                  repeat,
                  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  count:
                    repeat === "once"
                      ? 1
                      : Number(new FormData(event.currentTarget).get("count")),
                  videoId: tracks[0],
                  tracks: tracks.slice(1),
                  channelId: data.channel?.id,
                  startsAt: date.toISOString(),
                  endsAt: new Date(end).toISOString(),
                });
              }}
            >
              <label className="block">
                YouTube event title
                <Input name="title" required maxLength={100} />
              </label>
              <label className="block">
                Description
                <textarea
                  name="description"
                  maxLength={5000}
                  className="block w-full rounded-md border bg-background p-2"
                />
              </label>
              <label className="block">
                Visibility
                <select
                  name="privacy"
                  className="block w-full rounded-md border bg-background p-2"
                >
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public</option>
                </select>
              </label>
              <label className="block">
                Thumbnail (optional, JPEG or PNG up to 2 MB)
                <Input
                  type="file"
                  accept="image/jpeg,image/png"
                  disabled={reading}
                  onChange={(e) => {
                    setThumbnail(null);
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.size > 2097152) {
                      setMessage("Choose an image under 2 MB.");
                      e.target.value = "";
                      return;
                    }
                    const reader = new FileReader();
                    setReading(true);
                    reader.onload = () => setThumbnail(String(reader.result));
                    reader.onerror = () =>
                      setMessage("Could not read thumbnail.");
                    reader.onloadend = () => setReading(false);
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
              {saved.length > 0 && (
                <label className="block">
                  Load saved playlist
                  <select
                    className="block w-full rounded-md border bg-background p-2"
                    value=""
                    onChange={(e) => {
                      const list = saved.find((p) => p.id === e.target.value);
                      if (list?.items.length)
                        setTracks(list.items.map((i) => i.video.id));
                    }}
                  >
                    <option value="">Choose a playlist</option>
                    {saved.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {tracks.map((id, i) => (
                <div key={i} className="flex items-end gap-2">
                  <label className="grow">
                    Video {i + 1}
                    <select
                      className="block w-full rounded-md border bg-background p-2"
                      required
                      value={id}
                      onChange={(e) =>
                        setTracks(
                          tracks.map((v, j) => (i === j ? e.target.value : v)),
                        )
                      }
                    >
                      <option value="">Choose a video</option>
                      {data.videos.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {tracks.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setTracks(tracks.filter((_, j) => i !== j))
                      }
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                disabled={tracks.length >= 200}
                onClick={() => setTracks([...tracks, ""])}
              >
                Add playlist video
              </Button>
              <p className="text-sm">
                This order is saved with the booking and loops until the end
                time.
              </p>
              <label className="block">
                YouTube destination
                <select
                  required
                  defaultValue=""
                  className="block w-full rounded-md border bg-background p-2"
                  key={data.channel.id}
                >
                  <option value="" disabled>
                    Choose a channel
                  </option>
                  <option value={data.channel.id}>{data.channel.name}</option>
                </select>
              </label>
              <label className="block">
                Start time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                <Input
                  type="datetime-local"
                  required
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
              <label className="block">
                End time
                <Input
                  required
                  type="datetime-local"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
              <label className="block">
                Repeat
                <select
                  className="block bg-background border rounded-md p-2 w-full"
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                >
                  <option value="once">Once</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly on the selected weekday</option>
                </select>
              </label>
              {repeat !== "once" && (
                <label className="block">
                  Total broadcasts (including first)
                  <Input
                    name="count"
                    type="number"
                    min={2}
                    max={52}
                    defaultValue={4}
                    required
                  />
                </label>
              )}
              {valid && (
                <p>
                  {format(date)} / {date.toUTCString()}
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                Playback stops at the end time. Stop earlier in the{" "}
                <Link href="/video-library" className="underline">
                  video library
                </Link>
                .
              </p>
              <p>
                Allow at least 90 seconds for event setup. PermaRelay prepares your
                media based on file size. Schedule large playlists well in
                advance.
              </p>
              <Button disabled={busy || reading}>Schedule broadcast</Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
export default function Page() {
  return (
    <AuthGuard>
      <AppShell
        title="Schedule"
        description="Schedule an uploaded video for YouTube."
      >
        <Schedule />
      </AppShell>
    </AuthGuard>
  );
}
