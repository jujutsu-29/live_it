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
        assert.equal(cmd.input.IfMatch, state.etag);
        return { Body: Readable.from(["abc"]) };
      }
      return { ETag: state.etag, ContentLength: 3 };
    }
  }
  const deps = {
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
  new Function("require", "exports", code)(
    (id) => deps[id] ?? require(id),
    impl,
  );
  return Object.assign(state, impl);
}
test("recurring downloads reuse completed versions and isolate active files", async (t) => {
  const m = setup(t);
  const [first, second] = await Promise.all([
    m.downloadVideo("uploads/a"),
    m.downloadVideo("uploads/a"),
  ]);
  assert.notEqual(first, second);
  fs.unlinkSync(first);
  assert.equal(fs.readFileSync(second, "utf8"), "abc");
  fs.unlinkSync(second);
  await m.downloadVideo("uploads/a");
  assert.equal(m.gets, 1);
  m.etag = "changed";
  await m.downloadVideo("uploads/a");
  assert.equal(m.gets, 2);
});
