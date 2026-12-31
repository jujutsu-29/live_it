const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");

// Exercise both entry points without network, credentials or an actual broadcast.
function load(file, dependencies) {
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const exports = {};
  new Function("require", "exports", "fetch", js)(
    (id) => dependencies[id],
    exports,
    dependencies.fetch,
  );
  return exports;
}

function setup() {
  const rows = [],
    jobs = [];
  const templates = [];
  const db = {
    eventSettings: {
      create: ({ data }) => ({ id: String(templates.push(data) - 1) }),
    },
    $transaction: (fn) => fn(db),
    $queryRaw: () => {},
    user: {
      findUnique: () => ({
        streamKey: "encrypted",
        accounts: [{ providerAccountId: "channel" }],
      }),
    },
    video: {
      findMany: () => [{ id: "video", s3Key: "uploads/u/sg-video" }],
      findFirst: () => ({
        s3Key: "uploads/u/sg-video",
        user: { streamKey: "encrypted" },
      }),
    },
    broadcast: {
      createMany: ({ data }) =>
        data.forEach((data) => db.broadcast.create({ data })),
      findFirst: ({ where }) =>
        rows.find(
          (r) =>
            r.status === "scheduled" &&
            r.startsAt < where.startsAt.lt &&
            r.endsAt > where.OR[1].endsAt.gt,
        ),
      findUnique: ({ where: { userId_startsAt: key } }) =>
        rows.find(
          (r) => r.userId === key.userId && +r.startsAt === +key.startsAt,
        ),
      create: ({ data }) => {
        if (rows.some((r) => +r.startsAt === +data.startsAt))
          throw { code: "P2002" };
        const row = {
          ...data,
          settings: templates[data.settingsId],
          eventState: "ready",
          prepareAt: null,
          eventKey: "encrypted",
          id: String(rows.length),
          status: "scheduled",
        };
        rows.push(row);
        return row;
      },
      findMany: ({ where }) =>
        rows.filter(
          (r) =>
            r.status === where.status &&
            (where.AND
              ? r.startsAt <= where.AND[1].OR[1].startsAt.lte ||
                (r.prepareAt && r.prepareAt <= where.AND[1].OR[0].prepareAt.lte)
              : !r.prepareAt && r.startsAt <= where.startsAt.lte),
        ),
      updateMany: ({ where, data }) => {
        const match = rows.filter((r) =>
          Object.entries(where).every(([k, v]) =>
            v?.in ? v.in.includes(r[k]) : r[k] === v,
          ),
        );
        match.forEach((r) => Object.assign(r, data));
        return { count: match.length };
      },
      update: ({ where, data }) =>
        Object.assign(
          rows.find((r) => r.id === where.id),
          data,
        ),
    },
  };
  const deps = {
    "./media.js": {
      preparationTime: async (keys, start) => new Date(+start - 100000),
    },
    "@liveit/db": { db, decrypt: () => "test-stream-key" },
    "@/lib/auth": { auth: () => ({ user: { id: "u" } }) },
    "@/lib/youtube": { YOUTUBE_OAUTH_PROVIDER: "youtube-live" },
    "./queue.js": { addStreamJob: (job) => jobs.push(job) },
  };
  const api = load("apps/live_it/app/api/schedule/route.ts", deps);
  const worker = load("apps/worker/src/scheduler.ts", deps);
  const time = Date.now() + 120000;
  const book = (values = {}) =>
    api.POST({
      json: async () => ({
        videoId: "video",
        title: "Test",
        channelId: "channel",
        startsAt: new Date(time).toISOString(),
        endsAt: new Date(time + 60000).toISOString(),
        ...values,
      }),
    });
  return { book, time, rows, jobs, ...api, ...worker };
}

test("concurrent retries share a booking and competing workers dispatch once", async () => {
  const { book, time, rows, jobs, dispatchDue } = setup();
  const [a, b] = await Promise.all([book(), book()]);
  assert.equal((await a.json()).id, (await b.json()).id);
  assert.equal(rows.length, 1);
  assert.equal(
    (
      await book({
        startsAt: new Date(time + 60000).toISOString(),
        endsAt: new Date(time + 120000).toISOString(),
      })
    ).status,
    201,
  );
  await dispatchDue(new Date(time - 60001));
  assert.equal(jobs.length, 0);
  await Promise.all([
    dispatchDue(new Date(time - 60000)),
    dispatchDue(new Date(time - 60000)),
  ]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].broadcastId, rows[0].id);
});
test("cancellation survives retry and prevents execution", async () => {
  const { book, time, DELETE, dispatchDue, jobs } = setup();
  const { id } = await (await book()).json();
  assert.equal(
    (await DELETE({ url: "https://test/api/schedule?id=" + id })).status,
    200,
  );
  assert.equal((await (await book()).json()).status, "cancelled");
  await dispatchDue(new Date(time));
  assert.equal(jobs.length, 0);
});
test("reject invalid sources, local timestamps and past dates", async () => {
  const { book, rows } = setup();
  for (const input of [
    { videoId: "foreign" },
    { channelId: "foreign" },
    { startsAt: "2030-01-01T09:00" },
    { startsAt: new Date(0).toISOString() },
  ])
    assert.equal((await book(input)).status, 400);
  assert.equal(rows.length, 0);
});
test("missed broadcasts fail instead of starting unexpectedly", async () => {
  const { book, time, dispatchDue, jobs, rows } = setup();
  await book();
  await dispatchDue(new Date(time + 61000));
  assert.equal(rows[0].status, "failed");
  assert.equal(jobs.length, 0);
});
test("reject backwards and overlapping windows", async () => {
  const { book, time } = setup();
  assert.equal(
    (await book({ endsAt: new Date(time).toISOString() })).status,
    400,
  );
  await book();
  assert.equal(
    (await book({ startsAt: new Date(time + 1000).toISOString() })).status,
    409,
  );
});
test("weekly recurrence preserves New York wall time across DST", async () => {
  const { book, rows } = setup();
  const values = {
    startsAt: "2099-03-02T15:00:00.000Z",
    endsAt: "2099-03-02T16:00:00.000Z",
    repeat: "weekly",
    count: 4,
    zone: "America/New_York",
  };
  assert.equal((await book(values)).status, 201);
  await book(values);
  assert.equal(rows.length, 4);
  assert.equal(rows[2].startsAt.getUTCHours(), 14);
});
test("ordered playlist snapshot validates every source", async () => {
  const { book, dispatchDue, time, jobs } = setup();
  assert.equal((await book({ tracks: ["foreign"] })).status, 400);
  await book({ tracks: ["video", "video"] });
  await dispatchDue(new Date(time));
  assert.deepEqual(jobs[0].keys, ["uploads/u/sg-video", "uploads/u/sg-video"]);
});
test("preloads early and gates encoder start and stop on absolute deadlines", async () => {
  const { EventEmitter } = require("node:events");
  let loaded, started, stopped;
  const events = [];
  const queue = load("apps/worker/src/queue.ts", {
    "node:path": require("node:path"),
    "node:fs/promises": { rm: async () => {} },
    "@liveit/db": {
      db: {
        video: { updateMany: async () => {} },
        broadcast: {
          updateMany: async () => ({ count: 1 }),
          update: async () => {},
        },
      },
    },
    "./media.js": {
      downloadPlaylist: async () => {
        loaded = Date.now();
        return ["local.mp4"];
      },
    },
    "./stream.js": {
      startStreaming: () => {
        started = Date.now();
        const child = new EventEmitter();
        child.kill = () => {
          stopped = Date.now();
          child.emit("close");
        };
        queueMicrotask(() => child.emit("spawn"));
        return child;
      },
    },
  });
  const start = Date.now() + 150,
    end = start + 150;
  queue.addStreamJob({
    id: "a",
    userId: "u",
    broadcastId: "b",
    startsAt: new Date(start),
    endsAt: new Date(end),
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.ok(
    loaded < start && started >= start && started < end && stopped >= end,
  );
});

test("YouTube event binds a dedicated stream and applies thumbnail and visibility", async () => {
  const calls = [];
  const responses = [
    { id: "event" },
    { id: "stream", cdn: { ingestionInfo: { streamName: "test-stream-key" } } },
    {},
    {},
  ];
  const { createEvent } = load("apps/worker/src/events.ts", {
    "@liveit/db": { encrypt: async (key) => "encrypted-" + key },
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      return Response.json(responses.shift());
    },
  });
  const start = new Date(),
    end = new Date(+start + 60000);
  const result = await createEvent(
    "mock",
    {
      title: "Preview",
      description: "Example",
      privacy: "unlisted",
      thumbnail: "data:image/jpeg;base64,/9g=",
    },
    start,
    end,
  );
  assert.equal(result.youtubeId, "event");
  assert.equal(result.eventKey, "encrypted-test-stream-key");
  const event = JSON.parse(calls[0].body);
  assert.equal(event.status.privacyStatus, "unlisted");
  assert.equal(event.snippet.scheduledEndTime, end.toISOString());
  assert.ok(
    event.contentDetails.enableAutoStart && event.contentDetails.enableAutoStop,
  );
  assert.match(calls[2].url, /bind.*id=event&streamId=stream/);
  assert.match(calls[3].url, /thumbnails.*videoId=event/);
});
test("reject invalid visibility, title or thumbnail before reservation", async () => {
  const { book, rows } = setup();
  for (const input of [
    { privacy: "all" },
    { thumbnail: "test" },
    { title: "" },
  ])
    assert.equal((await book(input)).status, 400);
  assert.equal(rows.length, 0);
});

test("retries cannot silently change event visibility", async () => {
  const { book, rows } = setup();
  await book();
  assert.equal((await book({ privacy: "public" })).status, 409);
  assert.equal(rows.length, 1);
});
test("series cancellation covers pending and preparing occurrences", async () => {
  const { book, rows, DELETE, dispatchDue, time } = setup();
  const { seriesId } = await (await book({ repeat: "daily", count: 3 })).json();
  await dispatchDue(new Date(time - 60000));
  assert.ok(rows.some((row) => row.status === "preparing"));
  const result = await DELETE({
    url: "https://test/api/schedule?series=1&id=" + seriesId,
  });
  assert.equal(result.status, 200);
  assert.ok(rows.every((row) => row.status === "cancelled"));
});
test("failed YouTube stream creation removes the unfinished event", async () => {
  const calls = [];
  const { createEvent } = load("apps/worker/src/events.ts", {
    "@liveit/db": {},
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      return calls.length === 2
        ? new Response(null, { status: 403 })
        : Response.json({ id: "event" });
    },
  });
  await assert.rejects(
    createEvent(
      "mock",
      {
        title: "Example",
        privacy: "private",
        description: "",
        thumbnail: null,
      },
      new Date(),
      null,
    ),
  );
  assert.equal(calls[2].method, "DELETE");
  assert.match(calls[2].url, /liveBroadcasts[?]id=event/);
});

test("planned lead dispatches earlier than the one-minute fallback", async () => {
  const { time, book, planUpcoming, dispatchDue, jobs } = setup();
  await book();
  await planUpcoming();
  await dispatchDue(new Date(time - 100001));
  assert.equal(jobs.length, 0);
  await dispatchDue(new Date(time - 100000));
  assert.equal(jobs.length, 1);
  assert.equal(+jobs[0].startsAt, time);
});
