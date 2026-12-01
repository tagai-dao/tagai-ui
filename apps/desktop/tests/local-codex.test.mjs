import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { Agent } from "../runtime/model.mjs";
const forbidden = () =>
  assert.fail("订阅模式不得使用 API Key 或直接发 API 请求");
test("subscription uses existing allowlisted tools, streams reply and never fetches an API key", async () => {
  const store = new Store(":memory:");
  try {
    store.put("settings", { id: "main", provider: "codex" });
    let count = 0;
    const agent = new Agent({
      store,
      getKey: forbidden,
      fetcher: forbidden,
      codexEnabled: true,
      emit() {},
      invoke(name) {
        count++;
        assert.equal(name, "protocol_help");
        return { text: "ok" };
      },
      codex: async ({ tools, invoke, signal, delta }) => {
        assert.ok(!tools.some((t) => t.name === "order.execute"));
        await assert.rejects(invoke("order.execute", {}, signal), /未允许/);
        const text = await invoke(
          "protocol_help",
          { operation: "trade" },
          signal,
        );
        assert.equal(JSON.parse(text).text, "ok");
        delta("你好");
        return "你好";
      },
    });
    const result = await agent.chat("one", "你好");
    assert.equal(count, 1);
    assert.equal(result.messages.at(-1).text, "你好");
    agent.codex = async () => {
      throw new Error("订阅额度不足");
    };
    await assert.rejects(agent.chat("one", "继续"), /额度/);
    agent.codexEnabled = false;
    await assert.rejects(agent.chat("one", "继续"), /未启用/);
  } finally {
    store.close();
  }
});
