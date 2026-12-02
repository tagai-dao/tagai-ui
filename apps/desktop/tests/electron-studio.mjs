// Run after studio:prepare (development) or set TAGCLAW_EXECUTABLE to a packaged Mac app.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { _electron } from "playwright";

const dir = await realpath(
  await mkdtemp(path.join(os.tmpdir(), "tagclaw-studio-ui-")),
);
const executable = process.env.TAGCLAW_EXECUTABLE;
const app = await _electron.launch({
  executablePath: executable || createRequire(import.meta.url)("electron"),
  args: [...(executable ? [] : ["."]), "--user-data-dir=" + dir],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
let editorPid;
try {
  const page = await app.firstWindow();
  await page.getByRole("button", { name: /游戏工作室/ }).click();
  await page.getByRole("button", { name: "打开 AI 游戏 IDE" }).click();
  const suffix =
    "/OhMyGame.app/Contents/MacOS/OhMyGame --user-data-dir=" +
    path.join(dir, "game-editor");
  for (let i = 0; i < 50 && !editorPid; i++) {
    const line = execFileSync("ps", ["-axo", "pid=,command="], {
      encoding: "utf8",
    })
      .split("\n")
      .find((line) => line.trimEnd().endsWith(suffix));
    if (line) editorPid = Number(line.trim().split(/\s+/, 1)[0]);
    else await delay(200);
  }
  assert.ok(
    editorPid,
    "Expected the bundled editor using the TagClaw test profile",
  );
  await page.getByRole("button", { name: "从商队 Web 模板开始" }).click();
  await page.getByRole("button", { name: "验证当前草稿" }).click();
  await page.getByText(/3 站实测报价 4 \/ 7 \/ 10/).waitFor();
} finally {
  if (editorPid) process.kill(editorPid, "SIGTERM");
  await app.close();
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 300,
  });
}
