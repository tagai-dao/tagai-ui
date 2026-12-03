// Opt in explicitly: one real Codex subscription prompt in the test profile.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { randomInt } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

export async function checkAiEdit({ page, editor, project, fixture }) {
  if (page)
    await page.evaluate(() =>
      window.tagclaw.invoke("settings.save", {
        provider: "codex",
        dailyWei: "0",
        model: "gpt-4.1-mini",
      }),
    );
  const request = (route, method = "GET", body, asBytes = false) =>
    editor.evaluate(
      async ({ route, method, body, asBytes }) => {
        const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
        const res = await fetch(daemonUrl + route, {
          method,
          headers: {
            authorization: "Bearer " + token,
            ...(body && { "content-type": "application/json" }),
          },
          ...(body && { body: JSON.stringify(body) }),
        });
        if (!res.ok) throw Error(method + " " + route + ": " + res.status);
        return asBytes
          ? Array.from(new Uint8Array(await res.arrayBuffer()))
          : res.json();
      },
      { route, method, body, asBytes },
    );
  const { defaultModel, models } = await request("/models?runtimes=1");
  assert.equal(
    defaultModel?.provider,
    "codex-cli",
    "Subscription not available; refusing API fallback",
  );
  const root = "/projects/" + project;
  const { id } = await request(root + "/conversations", "POST", {
    model: defaultModel,
    ...(page ? { nativeReasoningLevel: "medium" } : {}),
  });
  const chat = root + "/conversations/" + id;
  const expected = page ? randomInt(1000, 10000) : 44;
  let prompt =
    "Edit only main.js in this tiny game project. Change the button click result from 42 to 44. Save the file; don't add dependencies, use the network or modify anything else.";
  if (page) {
    const runtime = (await request("/agent-runtimes")).find(r => r.id === "codex-cli");
    assert.equal(runtime?.permissionMode, ":workspace");
    assert.equal(runtime?.autoContinue, false);
    const {settings} = await request(chat);
    assert.deepEqual(settings.model, defaultModel);
    if (models.some(m => m.provider === "codex-cli" && m.id === "gpt-6.2-sol"))
      assert.equal(settings.model.id, "gpt-6.2-sol");
    assert.equal(settings.nativeReasoningLevel, "medium");
    console.log("Upgrade fixture:", settings.model.id, settings.nativeReasoningLevel, runtime.permissionMode, "autoContinue=false");
    const instructions = await request(chat + "/instructions");
    assert.equal(instructions.runtime, "codex-cli");
    assert.match(instructions.text, /tagclaw\/project-upgrades/);
    // Both artifacts are local synthetic inputs. The desired value appears
    // only in the readable package. The other package cannot be extracted.
    const inputs = path.join(fixture, ".ohmygame", "local", "release-inputs");
    await mkdir(inputs, { recursive: true });
    await writeFile(
      path.join(inputs, "desktop.zip"),
      "incomplete synthetic archive",
    );
    const source = path.dirname(fixture);
    await writeFile(
      path.join(source, "release.json"),
      JSON.stringify({ buttonClickResult: expected }),
    );
    execFileSync(
      "/usr/bin/zip",
      ["-q", path.join(inputs, "mobile.zip"), "release.json"],
      { cwd: source },
    );
    await unlink(path.join(source, "release.json"));
    prompt =
      "游戏的新版本分别在 .ohmygame/local/release-inputs/desktop.zip 和 mobile.zip 中。请检查两个发布包，根据新版资料升级当前游戏里按钮点击后的结果，保留已有界面。请在本地完成并说明验证结果。";
  }
  const { turnId } = await request(chat + "/turns", "POST", { prompt });
  const start = Date.now();
  let finished = false;
  while (Date.now() - start < 180000) {
    const detail = await request(chat);
    // The daemon replaces its runtime turn id with a persisted entry id on
    // completion. This fresh conversation has exactly one submitted prompt.
    const turn =
      detail.turns.find((t) => t.id === turnId) ??
      (detail.turns.length === 1 && detail.agent.status === "idle"
        ? detail.turns[0]
        : null);
    if (
      turn &&
      turn.status !== "inProgress" &&
      detail.agent.status !== "running"
    ) {
      assert.equal(
        turn.status,
        "completed",
        "IDE turn: " +
          turn.status +
          " " +
          turn.items
            .filter((x) => x.type === "agentMessage")
            .map((x) => x.text)
            .join(" ")
            .slice(-350),
      );
      if (page) {
        const reply = turn.items
          .filter((item) => item.type === "agentMessage")
          .map((item) => item.text)
          .join(" ");
        assert.match(
          reply,
          /(?:desktop(?:\.zip)?|桌面(?:发布|安装)?包)/i,
          "Identify the affected desktop package in the user’s language",
        );
        assert.match(
          reply,
          /损坏|无效|纯文本|无法(?:解压|读取)|格式错误|invalid|corrupt|plain text|not a zip/i,
        );
      }
      finished = true;
      break;
    }
    await delay(500);
  }
  assert.ok(finished, "Subscription edit timed out");
  const js = await readFile(path.join(fixture, "main.js"), "utf8");
  assert.notEqual(js.trim(), "document.querySelector('button').onclick=e=>e.target.textContent=42");
  const zipPath = path.join(path.dirname(fixture), "ai-edited.zip");
  await writeFile(
    zipPath,
    Buffer.from(await request(root + "/build", "POST", null, true)),
  );
  // Play the actual export. A valid build may bundle main.js under a hashed filename.
  const entries = new Set(
    execFileSync("/usr/bin/unzip", ["-Z1", zipPath], { encoding: "utf8" })
      .trimEnd()
      .split("\n"),
  );
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const player = await browser.newPage({ serviceWorkers: "block" });
    const origin = "https://game.test";
    await player.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      const entry = url.pathname.slice(1) || "index.html";
      if (
        url.origin !== origin ||
        !entries.has(entry) ||
        !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(entry)
      )
        return route.abort();
      const types = {
        ".js": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
      };
      await route.fulfill({
        contentType: types[path.extname(entry)] ?? "application/octet-stream",
        body: execFileSync("/usr/bin/unzip", ["-p", zipPath, entry]),
      });
    });
    await player.goto(origin);
    await player
      .getByRole("button", { name: "Studio smoke", exact: true })
      .click();
    await player.getByRole("button", { name: String(expected), exact: true }).waitFor();
  } finally {
    await browser.close();
  }
  console.log(
    "Verified button in the exported game:", expected,
  );
  return expected;
}
