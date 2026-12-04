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
  await page.getByRole("button", { name: "⚙ 设置" }).click();
  await page.getByRole("navigation",{name:"设置分类"}).getByRole("button",{name:"Agent",exact:true}).click();
  await page.evaluate(async () => {
    const invoke = window.tagclaw.invoke;
    // Import the system subscription into this disposable profile.
    await invoke("settings.save",{provider:"codex",model:"gpt-4.1-mini",dailyWei:"0"});
    const {models} = await invoke("studio.agentModels");
    const model = models.find(m => m.provider === "codex-cli");
    if (!model) throw Error("本机 Codex 订阅不可用");
    await invoke("studio.selectAgent",{provider:model.provider,id:model.id});
    await invoke("studio.enableWalletTools");
  });
  const route = await page.evaluate(async () => {
    const invoke=window.tagclaw.invoke;
    const {id}=await invoke("conversation.new");
    return invoke("studio.chat",{id,text:"这是只读测试。调用 protocol_help 查询 trade，成功后只回答 TAGCLAW_OK。"});
  });
  const editor=app.context().pages().find(p=>p.url().includes("dist/renderer/index.html"));
  assert.ok(editor);
  await editor.waitForFunction(async route => {
    const [,project,conv]=route.split("/");
    const {daemonUrl,token}=window.ohMyGameDesktop.runtime;
    const res=await fetch(daemonUrl+"/projects/"+project+"/conversations/"+conv,{headers:{authorization:"Bearer "+token}});
    const {turns}=await res.json();
    return turns.some(t=>t.status==="completed" && t.items.some(item=>item.type==="assistantMessage" && JSON.stringify(item).includes("TAGCLAW_OK")) && JSON.stringify(t.items).includes("protocol_help"));
  },route,{timeout:180000});
  console.log("Packaged subscription chat and read-only TagClaw tool: PASS");
} finally {
  await app.close();
}
