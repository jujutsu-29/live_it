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
  new Function("require", "exports", js)((id) => dependencies[id], exports);
  return exports;
}

function setup() {
  const rows = [],
    jobs = [];
  const db = {
    $transaction: (fn) => fn(db),
    $queryRaw: () => {},
    user: {
      findUnique: () => ({
        streamKey: "encrypted",
        accounts: [{ providerAccountId: "channel" }],
      }),
    },
    video: {
      findMany: () => [{ id: "video" }],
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
        const row = { ...data, id: String(rows.length), status: "scheduled" };
        rows.push(row);
        return row;
      },
      findMany: ({ where }) =>
        rows.filter(
          (r) => r.status === where.status && r.startsAt <= where.startsAt.lte,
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
  const start = Date.now() + 150,
    end = start + 150;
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
    "./stream.js": {
      downloadVideo: async () => {
        loaded = Date.now();
        return "local.mp4";
      },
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
