const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const ts = require("typescript");
function setup(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "liveit-media-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const state = { etag: "v1", gets: 0, dir };
  class HeadObjectCommand {
    constructor(input) {
      this.input = input;
    }
  }
  class GetObjectCommand extends HeadObjectCommand {}
  class S3Client {
    async send(cmd) {
      if (cmd instanceof GetObjectCommand) {
        state.gets++;
        if (state.fetch) return state.fetch(cmd.input.Key);
        assert.equal(cmd.input.IfMatch, state.etag);
        return { Body: Readable.from(["abc"]) };
      }
      return { ETag: state.etag, ContentLength: state.size ?? 3 };
    }
  }
  const deps = {
    "node:timers/promises": { setTimeout: async () => {} },
    "@aws-sdk/client-s3": { S3Client, GetObjectCommand, HeadObjectCommand },
    "node:os": { homedir: () => dir },
    ...overrides,
  };
  const code = ts.transpileModule(
    fs.readFileSync("apps/worker/src/media.ts", "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  const impl = {};
  new Function("require", "exports", "process", code)(
    (id) => deps[id] ?? require(id),
    impl,
    { env: overrides.env ?? {} },
  );
  return Object.assign(state, impl, {
    downloadVideo: async (key) =>
      (await impl.downloadPlaylist([key], new AbortController().signal))[0],
  });
}
test("each broadcast downloads its own temporary copy", async (t) => {
  const m = setup(t);
  const [first, second] = await Promise.all([
    m.downloadVideo("uploads/a"),
    m.downloadVideo("uploads/a"),
  ]);
  assert.notEqual(first, second);
  fs.unlinkSync(first);
  assert.equal(fs.readFileSync(second, "utf8"), "abc");
  fs.unlinkSync(second);
  assert.deepEqual(fs.readdirSync(path.dirname(first)), []);
  const next = await m.downloadVideo("uploads/a");
  assert.equal(m.gets, 3);
  assert.deepEqual(fs.readdirSync(path.dirname(next)), [path.basename(next)]);
});

test("concurrency is shared across playlists and playback order is stable", async (t) => {
  const m = setup(t);
  let active = 0,
    peak = 0;
  m.fetch = async (key) => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) =>
      setTimeout(resolve, key.endsWith("1") ? 40 : 5),
    );
    active--;
    return { Body: Readable.from([key.slice(-3)]) };
  };
  const signal = new AbortController().signal;
  const lists = await Promise.all(
    ["a", "b"].map((prefix) =>
      m.downloadPlaylist(
        [1, 2, 3, 4].map((i) => "uploads/" + prefix + "0" + i),
        signal,
      ),
    ),
  );
  assert.equal(peak, 3);
  assert.deepEqual(
    lists[0].map((file) => fs.readFileSync(file, "utf8")),
    ["a01", "a02", "a03", "a04"],
  );
});

test("capacity check covers the entire playlist before any GET and counts repeated media once", async (t) => {
  const m = setup(t, {
    "node:fs": {
      ...fs,
      statfsSync: () => ({ bsize: 1, bavail: 1024 ** 3 + 4 }),
    },
  });
  const signal = new AbortController().signal;
  await assert.rejects(
    m.downloadPlaylist(["uploads/a", "uploads/b"], signal),
    /Insufficient/,
  );
  assert.equal(m.gets, 0);
  await m.downloadPlaylist(["uploads/a", "uploads/a"], signal);
  assert.equal(m.gets, 1);
});
test("concurrent jobs cannot reserve the same bytes", async (t) => {
  const m = setup(t, {
    "node:fs": {
      ...fs,
      statfsSync: () => ({ bsize: 1, bavail: 1024 ** 3 + 4 }),
    },
  });
  const result = await Promise.allSettled([
    m.downloadVideo("uploads/a"),
    m.downloadVideo("uploads/b"),
  ]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
});

test("restart a truncated body without leaving a partial file", async (t) => {
  const m = setup(t);
  m.fetch = () => ({ Body: Readable.from([m.gets === 1 ? "a" : "abc"]) });
  assert.equal(
    fs.readFileSync(await m.downloadVideo("uploads/a"), "utf8"),
    "abc",
  );
  assert.equal(m.gets, 2);
  assert.ok(
    !fs
      .readdirSync(path.join(m.dir, "video_downloads"))
      .some((f) => f.endsWith(".part")),
  );
});
test("transient failures are bounded and forbidden responses are final", async (t) => {
  const m = setup(t);
  m.fetch = () => {
    throw { $metadata: { httpStatusCode: 503 } };
  };
  await assert.rejects(m.downloadVideo("uploads/a"));
  assert.equal(m.gets, 3);
  m.fetch = () => {
    throw { $metadata: { httpStatusCode: 403 } };
  };
  await assert.rejects(m.downloadVideo("uploads/a"));
  assert.equal(m.gets, 4);
});
test("abort stops retries", async (t) => {
  const m = setup(t);
  const control = new AbortController();
  m.fetch = () => {
    control.abort();
    throw { code: "ECONNRESET" };
  };
  await assert.rejects(m.downloadPlaylist(["uploads/a"], control.signal), {
    name: "AbortError",
  });
  assert.equal(m.gets, 1);
});

test("5 GB needs eleven minutes at 100 Mbps and repeated tracks count once", async (t) => {
  const m = setup(t);
  m.size = 5000000000;
  const start = new Date();
  const prep = await m.preparationTime(["uploads/a", "uploads/a"], start);
  assert.equal(+start - prep, 660000);
  assert.equal(m.gets, 0);
});

test("slower configured throughput increases the preparation window", async (t) => {
  const m = setup(t, { env: { MEDIA_DOWNLOAD_MBPS: "50" } });
  m.size = 5000000000;
  const start = new Date();
  assert.equal(
    +start - (await m.preparationTime(["uploads/a"], start)),
    1260000,
  );
});
