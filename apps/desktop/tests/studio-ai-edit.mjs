// Opt in explicitly: one real Codex subscription prompt in the test profile.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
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
  const { defaultModel } = await request("/models?runtimes=1");
  assert.equal(
    defaultModel?.provider,
    "codex-cli",
    "Subscription not available; refusing API fallback",
  );
  const root = "/projects/" + project;
  const { id } = await request(root + "/conversations", "POST", {
    model: defaultModel,
  });
  const chat = root + "/conversations/" + id;
  const { turnId } = await request(chat + "/turns", "POST", {
    prompt:
      "Edit only main.js in this tiny game project. Change the button click result from 42 to 44. Save the file; don't add dependencies, use the network or modify anything else.",
  });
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
      finished = true;
      break;
    }
    await delay(500);
  }
  assert.ok(finished, "Subscription edit timed out");
  const js = await readFile(path.join(fixture, "main.js"), "utf8");
  assert.match(js, /44/);
  const zipPath = path.join(path.dirname(fixture), "ai-edited.zip");
  await writeFile(
    zipPath,
    Buffer.from(await request(root + "/build", "POST", null, true)),
  );
  assert.equal(
    execFileSync("/usr/bin/unzip", ["-p", zipPath, "main.js"], {
      encoding: "utf8",
    }),
    js,
  );
  console.log(
    "Real subscription edited main.js; saved source matches IDE Web export.",
  );
}
