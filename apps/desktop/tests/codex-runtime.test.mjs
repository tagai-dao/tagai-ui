import test from "node:test";
import assert from "node:assert/strict";
import { discoverCodex } from "../runtime/codex-runtime.mjs";

test("the bundled desktop Codex wins even when Homebrew Codex is installed", () => {
  const bundled =
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";
  assert.equal(
    discoverCodex({
      env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin" },
      home: "/Users/example",
      accessible: (value) => {
        if (![bundled, "/opt/homebrew/bin/codex"].includes(value))
          throw new Error("missing");
      },
    }).cli,
    bundled,
  );
});
test("Codex discovery preserves installed PATH choices and ignores relative PATH entries", () => {
  const visited = [];
  const found = discoverCodex({
    env: { PATH: "relative:/custom/bin" },
    home: "/Users/example",
    accessible: (value) => {
      visited.push(value);
      if (value !== "/custom/bin/codex") throw new Error("missing");
    },
  });
  assert.equal(found.cli, "/custom/bin/codex");
  assert.ok(visited.every((value) => value.startsWith("/")));
  assert.throws(
    () =>
      discoverCodex({
        env: {},
        accessible: () => {
          throw new Error("missing");
        },
      }),
    /未找到本机 Codex 运行程序/,
  );
});
