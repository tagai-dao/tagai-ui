import { spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const binary = fileURLToPath(
  new URL(
    "../.local/studio-runtime/0.0.0-beta.5.12/OhMyGame.app/Contents/MacOS/OhMyGame",
    import.meta.url,
  ),
);
export async function compareUpstream(expected) {
  const dir = await mkdtemp(path.join(tmpdir(), "tagclaw-upstream-parity-")),
    data = path.join(dir, "data"),
    fixture = path.join(dir, "game");
  await mkdir(data);
  await mkdir(fixture);
  await writeFile(
    path.join(data, "onboarding.json"),
    JSON.stringify({ version: 1, status: "skipped", step: "welcome" }),
  );
  await writeFile(
    path.join(fixture, "index.html"),
    '<button>Studio smoke</button><script type="module" src="./main.js"></script>',
  );
  await writeFile(
    path.join(fixture, "main.js"),
    "document.querySelector('button').onclick=e=>e.target.textContent=42",
  );
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "",
    OHMYGAME_DATA_DIR: data,
    PI_CODING_AGENT_DIR: path.join(dir, "pi"),
  };
  for (const k of [
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "NODE_TLS_REJECT_UNAUTHORIZED",
  ])
    delete env[k];
  const child = spawn(
    binary,
    [
      "--user-data-dir=" + dir,
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
    ],
    { env, stdio: "ignore" },
  );
  const closed = new Promise((r) => child.once("exit", r));
  try {
    let port;
    for (let i = 0; i < 120 && !port; i++) {
      if (child.exitCode !== null) throw Error("Upstream exited");
      const f = await readFile(
        path.join(dir, "DevToolsActivePort"),
        "utf8",
      ).catch(() => "");
      port = Number(f.split("\n")[0]);
      if (!port) await delay(200);
    }
    assert.ok(port, "OhMyGame did not open its isolated test profile");
    const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const context = browser.contexts()[0];
    let editor;
    for (let i = 0; i < 250 && !editor; i++) {
      editor = context
        .pages()
        .find((p) => p.url().includes("/dist/renderer/index.html"));
      if (!editor) await delay(200);
    }
    assert.ok(editor, "Could not locate upstream IDE");
    const { id, bytes } = await editor.evaluate(async (workspacePath) => {
      const { daemonUrl, token } = window.ohMyGameDesktop.runtime,
        headers = {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        };
      const r = await fetch(daemonUrl + "/projects", {
        method: "POST",
        headers,
        body: JSON.stringify({
          workspacePath,
          name: "Embedded smoke game",
          type: "web-game",
        }),
      });
      if (!r.ok) throw Error("import " + r.status);
      const { id } = await r.json();
      const out = await fetch(daemonUrl + "/projects/" + id + "/build", {
        method: "POST",
        headers: { authorization: "Bearer " + token },
      });
      if (!out.ok) throw Error("export " + out.status);
      return { id, bytes: Array.from(new Uint8Array(await out.arrayBuffer())) };
    }, fixture);
    const hash = (b) => createHash("sha256").update(b).digest("hex");
    assert.equal(
      hash(Buffer.from(bytes)),
      hash(expected),
      "Different project bytes exported by upstream and embedded IDE",
    );
    const liveAI = process.env.STUDIO_AI_EDIT_E2E === "1";
    if (liveAI) {
      // Configure only this disposable upstream profile through the stock
      // model settings API; never import credentials or modify the application.
      const { studioAccount } = await import("../electron/studio-account.mjs");
      const { checkAiEdit } = await import("./studio-ai-edit.mjs");
      let failure;
      const prefs = studioAccount({
        profile: dir,
        getAccount: async () => ({ provider: "codex", hasKey: false }),
        getKey: async () => "",
        notify: (e) => {
          failure = e.error;
        },
      });
      try {
        const runtime = await editor.evaluate(() => ({
          url: window.ohMyGameDesktop.runtime.daemonUrl,
          token: window.ohMyGameDesktop.runtime.token,
        }));
        await prefs.refresh(runtime);
        assert.ok(!failure, failure);
        await checkAiEdit({ editor, project: id, fixture });
      } finally {
        await prefs.close();
      }
    }
    await editor.evaluate((id) => {
      location.hash = "#/projects/" + id;
    }, id);
    let played = false;
    for (let i = 0; i < 120 && !played; i++) {
      const start = editor.getByRole("button", {
        name: /启动预览|Start preview/i,
      });
      if ((await start.isVisible()) && (await start.isEnabled()))
        await start.click();
      for (const p of context.pages())
        for (const frame of p.frames()) {
          if (!frame.url().startsWith("http://127.0.0.1:")) continue;
          const button = frame.getByRole("button", {
            name: "Studio smoke",
            exact: true,
          });
          if (await button.count()) {
            await button.click();
            await frame
              .getByRole("button", { name: liveAI ? "44" : "42", exact: true })
              .waitFor();
            played = true;
          }
        }
      if (!played) await delay(200);
    }
    assert.ok(played, "OhMyGame preview did not accept real browser input");
    console.log(
      "Unmodified OhMyGame v0.0.0-beta.5.12: seed export matches TagClaw and interactive preview produced " +
        (liveAI ? "44 after the real AI edit." : "42."),
    );
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    await Promise.race([closed, delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await closed;
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
