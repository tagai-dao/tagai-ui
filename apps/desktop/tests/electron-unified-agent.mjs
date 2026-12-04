import { _electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = await mkdtemp(path.join(tmpdir(), "agent-smoke-"));
const seen = [];
const server = createServer(async (req, res) => {
  let data = "";
  for await (const c of req) data += c;
  const b = JSON.parse(data);
  const names = b.tools?.map((t) => t.function?.name);
  const result = b.messages.find((m) => m.role === "tool");
  seen.push({ names, result });
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(
    "data: " +
      JSON.stringify({
        id: "fixture",
        object: "chat.completion.chunk",
        created: 1,
        model: "test",
        choices: [
          {
            index: 0,
            delta: result
              ? { role: "assistant", content: "Agent integration fixture" }
              : {
                  role: "assistant",
                  tool_calls: [
                    {
                      index: 0,
                      id: "call1",
                      type: "function",
                      function: {
                        name: names.find((n) => n.endsWith("protocol_help")),
                        arguments: JSON.stringify({ operation: "trade" }),
                      },
                    },
                  ],
                },
            finish_reason: result ? "stop" : "tool_calls",
          },
        ],
      }) +
      "\n\ndata: [DONE]\n\n",
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)("electron"),
  args: [".", "--user-data-dir=" + dir],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const p = await app.firstWindow();
  await p.getByRole("button", { name: /游戏工作室/ }).click();
  let e;
  for (let i = 0; i < 200 && !e; i++) {
    e = app
      .context()
      .pages()
      .find((x) => x.url().includes("dist/renderer/index.html"));
    if (!e) await p.waitForTimeout(100);
  }
  assert(e, "工作室未启动");
  await e.locator(".home-page").first().waitFor();
  const provider = await e.evaluate(async (port) => {
    const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
    window.api = async (u, method = "GET", body) => {
      const r = await fetch(daemonUrl + u, {
        method,
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw Error(await r.text());
      return r.status === 204 ? null : r.json();
    };
    const { id } = await api("/settings/models/providers/custom", "POST", {
      name: "local-fixture",
      api: "openai-completions",
      baseUrl: "http://127.0.0.1:" + port + "/v1",
      authentication: "api_key",
      apiKey: "fixture",
      models: [
        {
          id: "test",
          name: "test",
          contextWindow: 32768,
          maxTokens: 1024,
          reasoning: false,
          supportsImages: false,
        },
      ],
    });
    await api("/settings/models/providers/" + id + "/enabled", "PATCH", {
      enabled: true,
    });
    return id;
  }, server.address().port);
  await p.evaluate(provider => window.tagclaw.invoke("studio.selectAgent",{provider,id:"test"}),provider);
  await p.evaluate(() => window.tagclaw.invoke("studio.enableWalletTools"));
  const { id } = await p.evaluate(() =>
    window.tagclaw.invoke("conversation.new"),
  );
  const route = await p.evaluate(
    (id) => window.tagclaw.invoke("studio.chat", { id, text: "Test fixture" }),
    id,
  );
  assert.match(route, /^conversation\/[a-f0-9-]+\/[a-f0-9-]+$/);
  for (let i = 0; i < 100 && !seen.some((s) => s.result); i++)
    await p.waitForTimeout(150);
  assert(
    seen.some((s) =>
      JSON.stringify(s.result?.content)?.includes("instructions"),
    ),
  );
} finally {
  await app.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
