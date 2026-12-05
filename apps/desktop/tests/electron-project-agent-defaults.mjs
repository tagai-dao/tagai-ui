// Opt-in packaged acceptance: two tiny subscription turns in a disposable project.
import assert from "node:assert/strict";
import { glob, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { _electron } from "playwright";

if (!process.env.TAGCLAW_EXECUTABLE || process.env.TAGCLAW_LIVE_CODEX !== "1")
  throw Error("Set TAGCLAW_EXECUTABLE and TAGCLAW_LIVE_CODEX=1 to run live subscription acceptance");
const env = { ...process.env };
for (const key of ["OPENAI_API_KEY", "CODEX_API_KEY", "ELECTRON_RUN_AS_NODE", "NODE_TLS_REJECT_UNAUTHORIZED"]) delete env[key];
const dir = await realpath(await mkdtemp(path.join(tmpdir(), "tagclaw-agent-defaults-")));
const workspace = path.join(dir, "test-game");
const projectName = "Agent defaults QA";
const old = ["gpt-6.2-astra", "high"], latest = ["gpt-6.2-sol", "medium"];
async function until(read, message, ms = 30000) {
  const end = Date.now() + ms;
  do {
    const value = await read();
    if (value) return value;
    await delay(150);
  } while (Date.now() < end);
  throw Error(message);
}
let app;
try {
  await mkdir(workspace);
  app = await _electron.launch({ executablePath: env.TAGCLAW_EXECUTABLE, args: ["--user-data-dir=" + dir], env });
  const host = await app.firstWindow();
  const button = (page, name) => page.getByRole("button", { name, exact: true }).first();
  const open = () => button(host, "选择 Agent").click();
  const close = () => button(host, "关闭设置").click();
  await open();
  const editor = await until(() => app.context().pages().find(p => p.url().includes("/dist/renderer/index.html")), "Studio not mounted");
  const request = (route, method = "GET", body) => editor.evaluate(async ({ route, method, body }) => {
    const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
    const r = await fetch(daemonUrl + route, { method, headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw Error(method + " " + route + ": " + r.status);
    return r.json();
  }, { route, method, body });
  const enabled = editor.getByRole("switch", { name: "提供 Codex 的模型" });
  await enabled.waitFor();
  if (await enabled.getAttribute("aria-checked") !== "true") await enabled.click();
  const profiles = await request("/agent-runtimes/codex-cli/profiles?recheck=1");
  assert.ok(profiles.some(p => p.id === "system" && p.auth?.status === "signed-in" && p.auth.billing === "subscription"), "No system Codex subscription; refusing fallback");
  await button(host, "刷新").click();
  const agent = host.getByLabel("默认 Agent"), effort = host.getByLabel("推理档位");
  const key = id => JSON.stringify(["codex-cli", id]);
  const save = async ([id, level]) => {
    await agent.selectOption(key(id));
    await effort.selectOption(level);
    await until(async () => {
      const c = await request("/models?runtimes=1");
      return c.defaultModel?.id === id && c.defaultModel.provider === "codex-cli" && c.defaultNativeReasoningLevel === level;
    }, "Global model/effort were not persisted");
    await close();
  };
  await save(old);
  const { id } = await request("/projects", "POST", { name: projectName, type: "web-game", workspacePath: workspace });
  await host.getByRole("button", { name: /游戏工作室/ }).first().click();
  await button(host, "项目").click();
  await editor.getByText(projectName, { exact: true }).filter({ visible: true }).first().click();
  await editor.locator(".project-frame").first().waitFor();
  const base = "/projects/" + id + "/conversations";
  const first = await until(async () => (await request(base))[0]?.id, "No first conversation");
  async function checkChat(cid, [model, level]) {
    const { settings } = await request(base + "/" + cid);
    assert.deepEqual([settings.model.provider, settings.model.id, settings.nativeReasoningLevel], ["codex-cli", model, level]);
  }
  await checkChat(first, old);
  await open();
  await until(async () => await agent.inputValue() === key(old[0]) && await effort.inputValue() === old[1], "Persisted selection missing on reopen");
  await save(latest);
  await button(editor, "新对话").click();
  const second = await until(async () => (await request(base)).find(c => c.id !== first)?.id, "No new conversation");
  await checkChat(first, old);
  await checkChat(second, latest);

  for (const [cid, expected] of [[first, old], [second, latest]]) {
    // No model or reasoning override on the turn. Link the exact native rollout
    // via the project's persisted resume marker, never inspect unrelated chats.
    await request(base + "/" + cid + "/turns", "POST", { prompt: "Reply only OK. Do not use tools or change files." });
    await until(async () => {
      const { turns } = await request(base + "/" + cid);
      if (!turns.length || turns[0].status === "inProgress") return false;
      assert.equal(turns[0].status, "completed");
      return true;
    }, "Codex turn did not complete", 120000);
    const rows = async file => (await readFile(file, "utf8")).trim().split("\n").map(s => JSON.parse(s));
    const [session] = await Array.fromAsync(glob("**/session/*" + cid + "*.jsonl", { cwd: dir }));
    assert.ok(session, "Missing studio session file for " + cid);
    const thread = (await rows(path.join(dir, session))).findLast(r => r.customType === "ohmygame-native-session" && r.data?.sessionId)?.data.sessionId;
    assert.match(thread ?? "", /^[a-f0-9-]{36}$/);
    const root = path.join(env.CODEX_HOME || path.join(homedir(), ".codex"), "sessions");
    const [rollout] = await Array.fromAsync(glob("*/*/*/rollout-*-" + thread + ".jsonl", { cwd: root }));
    assert.ok(rollout, "Missing Codex rollout for " + thread);
    const file = path.join(root, rollout);
    const turn = (await rows(file)).findLast(r => r.type === "turn_context" && r.payload.cwd === workspace);
    assert.deepEqual([turn?.payload.model, turn?.payload.effort], expected);
    console.log(cid, expected.join(" / "), file);
  }
} finally {
  try { await app?.close(); }
  finally { await rm(dir, { recursive: true, force: true }); }
}
