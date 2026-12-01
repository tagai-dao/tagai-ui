// Opt-in live acceptance. Uses subscription quota, no API key, only a built-in documentation query.
import { _electron } from "playwright";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const dir = mkdtempSync(path.join(tmpdir(), "tagclaw-subscription-"));
const env = { ...process.env, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
for (const k of [
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "ELECTRON_RUN_AS_NODE",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
])
  delete env[k];
const app = await _electron.launch({
  executablePath: process.env.TAGCLAW_EXECUTABLE,
  args: [`--user-data-dir=${dir}`],
  env,
});
try {
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "⚙ 模型与设置" }).click();
  await page.getByLabel("提供商").selectOption("codex");
  await page.getByRole("button", { name: "保存设置" }).click();
  await page.waitForFunction(() => !document.querySelector(".settings"));
  const result = await page.evaluate(async () => {
    const invoke = window.tagclaw.invoke;
    const state = await invoke("bootstrap");
    if (state.hasKey || state.settings.provider !== "codex")
      throw Error("wrong model route");
    const { id } = await invoke("conversation.new");
    const c = await invoke("chat", {
      id,
      text: "这是只读连接测试。请仅调用一次 protocol_help，operation 为 trade。成功后只回答 TAGCLAW_OK，不要调用其他工具。",
    });
    return {
      answer: c.messages.at(-1).text,
      tools: c.messages.filter((m) => m.role === "tool").map((m) => m.name),
    };
  });
  assert.match(result.answer, /TAGCLAW_OK/);
  assert.deepEqual(result.tools, ["protocol_help"]);
  console.log("Packaged subscription chat and read-only TagClaw tool: PASS");
} finally {
  await app.close();
}
