import test from "node:test";
import assert from "node:assert/strict";
import { studioClipboardPaths } from "../ci/studio-clipboard.mjs";

test("text, HTML and image representations fall through without reading their payload", async () => {
  const clipboard = {
    read: async () => [
      { types: ["text/plain", "text/html", "image/png"], getType: assert.fail },
    ],
  };
  assert.deepEqual(await studioClipboardPaths(clipboard, assert.fail), []);
});

test("file representations are snapshotted per item and duplicate paths are suppressed", async () => {
  const raw = 'electron application/osclipboard;format="public.file-url"';
  const items = ["/one", "/two", "/one"].map((path) => ({
    types: ["text/plain", raw],
    getType: async (type) => {
      assert.equal(type, raw);
      return new Blob([path]);
    },
  }));
  const parsed = await studioClipboardPaths(
    { read: async () => items },
    (snapshot, platform) => {
      assert.equal(platform, "darwin");
      assert.deepEqual(snapshot.availableFormats(), ["public.file-url"]);
      return [snapshot.readBuffer("public.file-url").toString()];
    },
    "darwin",
  );
  assert.deepEqual(parsed, ["/one", "/two"]);
});
