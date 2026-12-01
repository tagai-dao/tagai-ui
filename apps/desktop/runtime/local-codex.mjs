import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { accessSync, constants, mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Local internal build only. Never read auth.json, request tokens, or start login.
export async function localCodex({
  input,
  instructions,
  tools,
  invoke,
  delta,
  signal,
  statusOnly = false,
  network = process.env,
}) {
  const dirs = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  const cli = dirs
    .map((dir) => path.join(dir, "codex"))
    .find((p) => {
      try {
        accessSync(p, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  if (!cli)
    throw new Error("未找到本机 Codex CLI；请先安装并使用 ChatGPT 登录。");
  const env = { PATH: dirs.join(":") };
  for (const k of [
    "HOME",
    "USER",
    "LANG",
    "TMPDIR",
    "CODEX_HOME",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "https_proxy",
    "http_proxy",
    "all_proxy",
    "no_proxy",
    "SSL_CERT_FILE",
    "CODEX_CA_CERTIFICATE",
  ])
    if (network[k]) env[k] = network[k];
  const cwd = mkdtempSync(path.join(tmpdir(), "tagclaw-codex-"));
  // Config tables are merged by Codex: an empty mcp_servers alone is NOT an override.
  // Disable every named server before starting even the handshake. Never log listing output.
  let overrides = [];
  try {
    const { stdout } = await promisify(execFile)(cli, ["mcp", "list"], {
      cwd,
      env,
      signal,
      timeout: 7000,
      maxBuffer: 262144,
    });
    for (const line of stdout.split("\n")) {
      const name = line.trim().split(/\s+/)[0];
      if (
        name &&
        name !== "Name" &&
        /^[\w-]{1,100}$/.test(name) &&
        /\b(enabled|disabled)\b/.test(line)
      )
        overrides.push(
          "-c",
          `mcp_servers.${name}={enabled=false,command="/usr/bin/false"}`,
        );
    }
  } catch {
    rmdirSync(cwd);
    throw new Error("无法核对 Codex 工具配置，已停止连接");
  }
  const child = spawn(
    cli,
    [
      "app-server",
      "--listen",
      "stdio://",
      ...overrides,
      "-c",
      'model_provider="openai"',
      "-c",
      'web_search="disabled"',
      "-c",
      'model_reasoning_effort="low"',
      ...[
        "apps",
        "hooks",
        "plugins",
        "multi_agent",
        "shell_tool",
        "unified_exec",
        "computer_use",
        "browser_use",
        "in_app_browser",
        "code_mode_host",
        "image_generation",
      ].flatMap((f) => ["--disable", f]),
    ],
    { env, cwd, stdio: ["pipe", "pipe", "ignore"], detached: true },
  );
  const pending = new Map();
  let serial = 0,
    buffer = "",
    closed = false,
    failure,
    threadId,
    calls = 0,
    output = "";
  const life = new AbortController();
  const active = AbortSignal.any([
    life.signal,
    signal || AbortSignal.timeout(180000),
    AbortSignal.timeout(180000),
  ]);
  let complete, rejectTurn;
  const done = new Promise((res, rej) => {
    complete = res;
    rejectTurn = rej;
  });
  done.catch(() => {});
  function fail(error) {
    if (closed) return;
    closed = true;
    failure = error;
    life.abort();
    for (const p of pending.values()) p.reject(error);
    pending.clear();
    rejectTurn(error);
    if (child.pid)
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
  }
  const abort = () =>
    fail(new Error("Codex 请求已取消或超时；未切换到 API Key。"));
  active.addEventListener("abort", abort, { once: true });
  child.once("error", () => fail(new Error("Codex 进程无法启动")));
  child.once("close", () => {
    fail(new Error("Codex 进程已关闭"));
    try {
      rmdirSync(cwd);
    } catch {}
  });
  child.stdin.on("error", () => fail(new Error("Codex 本地连接已关闭")));
  function send(v) {
    if (closed) throw failure;
    child.stdin.write(JSON.stringify(v) + "\n");
  }
  function request(method, params) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(failure);
      const id = ++serial;
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    });
  }
  async function message(m) {
    if (!m.method) {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error)
        p.reject(new Error("Codex: " + String(m.error.message).slice(0, 300)));
      else p.resolve(m.result);
      return;
    }
    const v = m.params || {};
    if (m.id != null) {
      if (
        m.method !== "item/tool/call" ||
        !threadId ||
        v.threadId !== threadId ||
        !tools.some((t) => t.name === v.tool) ||
        ++calls > 8
      )
        throw new Error("Codex 请求了未授权的工具或超过单轮上限");
      const text = await invoke(v.tool, v.arguments, active);
      active.throwIfAborted();
      send({
        id: m.id,
        result: { success: true, contentItems: [{ type: "inputText", text }] },
      });
      return;
    }
    if (!threadId || v.threadId !== threadId) return;
    if (m.method === "item/agentMessage/delta") {
      output += v.delta;
      if (output.length > 120000) throw new Error("模型输出过长");
      delta(v.delta);
    }
    if (m.method === "turn/completed") {
      if (v.turn.status !== "completed")
        throw new Error(
          "Codex 未完成回复：" +
            String(v.turn.error?.message || v.turn.status).slice(0, 240),
        );
      complete(output);
    }
  }
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    if (buffer.length > 4 * 1024 * 1024)
      return fail(new Error("Codex 本地消息过大"));
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (!line.trim()) continue;
      try {
        void message(JSON.parse(line)).catch(fail);
      } catch {
        fail(new Error("无效 Codex 消息"));
      }
    }
  });
  try {
    if (active.aborted) abort();
    await request("initialize", {
      clientInfo: { name: "tagclaw_desktop", version: "0.1.0" },
      capabilities: { experimentalApi: true },
    });
    send({ method: "initialized" });
    const { account } = await request("account/read", { refreshToken: false });
    if (account?.type !== "chatgpt")
      throw new Error(
        "未检测到 ChatGPT 订阅会话，请在 Codex 中使用 ChatGPT 登录。",
      );
    if (statusOnly) return true;
    const mcp = await request("mcpServerStatus/list", {});
    if (
      !Array.isArray(mcp.data) ||
      mcp.data.some(
        (x) =>
          !overrides.includes(
            `mcp_servers.${x.name}={enabled=false,command="/usr/bin/false"}`,
          ) ||
          Object.keys(x.tools || {}).length ||
          x.resources?.length ||
          x.resourceTemplates?.length,
      ) ||
      mcp.nextCursor
    )
      throw new Error("无法隔离本机 MCP 工具，已停止本轮。");
    const catalog = await request("model/list", {});
    const candidates = catalog.data.filter((m) => !m.hidden);
    const model = (
      candidates.find((m) => m.model === "gpt-6.2-sol") ||
      candidates.find((m) => m.isDefault) ||
      candidates[0]
    )?.model;
    if (!model) throw new Error("当前 Codex 会话未提供模型");
    const thread = await request("thread/start", {
      model,
      cwd,
      ephemeral: true,
      environments: [],
      selectedCapabilityRoots: [],
      sandbox: "read-only",
      approvalPolicy: "never",
      modelProvider: "openai",
      allowProviderModelFallback: false,
      baseInstructions: instructions,
      dynamicTools: tools.map((t) => ({
        type: "function",
        name: t.name,
        inputSchema: t.parameters,
        description: t.description,
      })),
    });
    threadId = thread.thread.id;
    await request("turn/start", {
      threadId,
      environments: [],
      input: [{ type: "text", text: JSON.stringify(input), text_elements: [] }],
    });
    return await done;
  } finally {
    active.removeEventListener("abort", abort);
    fail(new Error("Codex 会话结束"));
  }
}
