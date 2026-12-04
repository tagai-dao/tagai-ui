import path from "node:path";
import { readFile, writeFile, realpath } from "node:fs/promises";
import { discoverCodex } from "../runtime/codex-runtime.mjs";
import { openModelAccess } from "./studio-model-access.mjs";

// Only change the TagClaw-managed provider and the default for new chats.
// Existing game conversations keep their explicitly selected model.
export function studioAccount({
  profile,
  getAccount,
  getKey,
  notify,
  findCli = () => discoverCodex().cli,
  openAccess = openModelAccess,
}) {
  let relay,
    previous,
    tail = Promise.resolve(),
    closed = false;
  const marker = path.join(profile, "tagclaw-provider.json");
  async function apply(runtime, startup) {
    if (closed) return;
    const account = await getAccount();
    async function api(route, method = "GET", body, missingOk = false) {
      const res = await fetch(runtime.url + route, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(45000),
        headers: {
          authorization: "Bearer " + runtime.token,
          ...(body && { "content-type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      if (res.status === 404 && missingOk) return null;
      if (!res.ok)
        throw new Error(
          "工作室配置失败（" +
            method +
            " " +
            route.split("?")[0] +
            "，" +
            res.status +
            "）",
        );
      return res.status === 204 ? null : res.json();
    }
    let id;
    try {
      id = JSON.parse(await readFile(marker, "utf8")).id;
      if (!/^custom-[0-9a-f-]{36}$/.test(id))
        throw new Error("工作室模型标记无效");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    // The editor owns agent selection. Migrate a legacy Desktop selection once;
    // only rebind an existing API relay after restart (its local port changes).
    if (startup && account.provider !== "codex" && !account.hasKey) return;
    const selected = startup ? (await api("/models?runtimes=1")).defaultModel : null;
    if (startup && (account.provider === "codex" ? selected : !account.hasKey)) return;
    const preserveSelection = startup && selected;
    const signature = JSON.stringify([
      account.provider,
      account.model,
      account.hasKey,
      runtime.url,
    ]);
    if (previous === signature && account.provider !== "codex") return;
    previous = undefined;
    await relay?.close();
    relay = undefined;
    if (
      id &&
      !(await api(
        "/settings/models/providers/" + id + "/custom",
        "GET",
        undefined,
        true,
      ))
    )
      id = undefined;
    if (account.provider === "codex") {
      if (id)
        await api("/settings/models/providers/" + id + "/enabled", "PATCH", {
          enabled: false,
        });
      const cli = findCli();
      const dir =
        process.env.CODEX_HOME && (await realpath(process.env.CODEX_HOME));
      const route = "/agent-runtimes/codex-cli";
      let profileId = "system";
      if (dir) {
        const profiles = await api(route + "/profiles");
        profileId = (
          profiles.find((p) => p.directory === dir) ??
          (await api(route + "/profiles", "POST", {
            name: "TagClaw Codex",
            configDirectory: dir,
          }))
        ).id;
      }
      await api(route, "PATCH", {
        enabled: true,
        binaryPath: cli,
        defaultProfileId: profileId,
        permissionMode: ":workspace",
        autoContinue: false,
      });
      try {
        const identity = (await api(route + "/profiles?recheck=1")).find(
          (p) => p.id === profileId,
        );
        if (
          identity?.auth?.status !== "signed-in" ||
          identity.auth.billing !== "subscription"
        )
          throw new Error(
            "未验证到 TagClaw 的 Codex 订阅会话；没有切换为 API 计费。",
          );
        const models = (await api("/models?runtimes=1")).models.filter(
          (m) => m.provider === "codex-cli",
        );
        const model = models.find((m) => m.id === "gpt-6.2-sol") ?? models[0];
        if (!model) throw new Error("当前 Codex 会话没有可用模型。");
        await api("/models/default", "PUT", {
          model: { provider: model.provider, id: model.id },
        });
      } catch (error) {
        await api(route, "PATCH", { enabled: false });
        throw error;
      }
    } else {
      // Revoke an earlier inherited Codex session also in upgraded profiles.
      let enabled;
      try {
        enabled = JSON.parse(
          await readFile(
            path.join(profile, "data/agent-runtimes.json"),
            "utf8",
          ),
        ).runtimes?.["codex-cli"]?.enabled;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      if (enabled && !startup)
        await api("/agent-runtimes/codex-cli", "PATCH", { enabled: false });
      if (account.hasKey) {
        relay = await openAccess({ getAccount, getKey });
        const payload = {
          name: "TagClaw Desktop",
          api: "openai-responses",
          baseUrl: relay.baseUrl,
          authentication: "api_key",
          apiKey: relay.token,
          models: [
            {
              id: account.model,
              name: account.model,
              contextWindow: 32768,
              maxTokens: 4096,
              reasoning: false,
              supportsImages: false,
            },
          ],
        };
        const result = await api(
          "/settings/models/providers/" + (id ? id + "/custom" : "custom"),
          id ? "PUT" : "POST",
          payload,
        );
        if (!id) {
          id = result.id;
          if (!/^custom-[0-9a-f-]{36}$/.test(id))
            throw new Error("未知工作室模型提供商");
          await writeFile(marker, JSON.stringify({ id }), { mode: 0o600 });
        }
        await api("/settings/models/providers/" + id + "/enabled", "PATCH", {
          enabled: true,
        });
        const item = (await api("/models")).models.find(
          (m) => m.provider === id && m.id === account.model,
        );
        if (!item) throw new Error("工作室未能加载 TagClaw 模型。");
        if (!preserveSelection) await api("/models/default", "PUT", {
          model: { provider: id, id: account.model },
          reasoningLevel: item.reasoningLevels.includes("off")
            ? "off"
            : item.reasoningLevels[0],
        });
      } else if (id)
        await api("/settings/models/providers/" + id + "/enabled", "PATCH", {
          enabled: false,
        });
    }
    previous = signature;
    notify({ type: "studio-account", error: "" });
  }
  return {
    refresh(runtime, startup = false) {
      tail = tail
        .then(() => apply(runtime, startup))
        .catch(async (e) => {
          previous = undefined;
          await relay?.close();
          relay = undefined;
          notify({ type: "studio-account", error: e.message });
        });
      return tail;
    },
    async close() {
      closed = true;
      await tail;
      await relay?.close();
    },
  };
}
