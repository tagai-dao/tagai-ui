import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Service } from "../runtime/service.mjs";
import { createProtocol } from "../runtime/protocol.mjs";

test("AI search flows through the service and the production protocol allowlist to the CLI command", async () => {
  const directory = mkdtempSync(`${tmpdir()}/tagclaw-service-`),
    requests = [];
  const prepare = createProtocol({
    run: async (file, args, options) => {
      requests.push({ file, args, options });
      return {
        data: [{ tick: "AIPRO", token: "0x" + "11".repeat(20) }],
        source: "public-api",
      };
    },
    createWallet: () => assert.fail("public search must not touch a wallet"),
    getExecutable: () => process.execPath,
  });
  const service = new Service(directory, () => {}, { protocol: prepare });
  try {
    const result = await service.tool(
      "search_tokens",
      { query: "AIPRO" },
      new AbortController().signal,
    );
    assert.equal(result.data[0].tick, "AIPRO");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].args[1], "token-search");
    assert.deepEqual(requests[0].options.input, { query: "AIPRO" });
    assert.equal(requests[0].options.signal.aborted, false);
    await assert.rejects(
      service.tool("shell", { command: "anything" }),
      /未允许/,
    );
    await assert.rejects(
      service.invoke("protocol.query", { command: "prepare-trade", input: {} }),
      /未允许/,
    );
    const help = await service.tool("protocol_help", { operation: "trade" });
    assert.match(help.instructions, /AgentSwapWrapper/);
    await service.invoke("pauseAll");
    const task = await service.tool("create_monitor", {
      tick: "AIPRO",
      direction: "above",
      threshold: 1,
      minutes: 1,
      expiresHours: 1,
    });
    assert.equal(task.status, "active");
    assert.equal(service.tasks.stopped, false);
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(
      service.tool("create_monitor", { tick: "B" }, cancelled.signal),
      /abort/i,
    );
    assert.equal(service.store.list("task").length, 1);
    service.store.put("order", {
      id: "one-order",
      conversationId: "one",
      status: "PREVIEW",
      intent: { input: { token: "0x" + "11".repeat(20) } },
    });
    service.store.put("order", {
      id: "other-order",
      conversationId: "other",
      status: "PREVIEW",
      intent: { input: { token: "0x" + "22".repeat(20) } },
    });
    const own = await service.tool("operation_history", {}, undefined, {
      conversationId: "one",
    });
    assert.deepEqual(
      own.orders.map((row) => row.id),
      ["one-order"],
    );
    await assert.rejects(
      service.tool("check_operation", { id: "other-order" }, undefined, {
        conversationId: "one",
      }),
      /不属于/,
    );
  } finally {
    service.close();
    rmSync(directory, { recursive: true });
  }
});
test("wallet readiness uses the same fixed adapter with cancellation rather than a global baw executable", async () => {
  const controller = new AbortController(),
    calls = [];
  const prepare = createProtocol({
    createWallet: () => ({
      call: async (args, options) => {
        calls.push(args);
        assert.equal(options.signal, controller.signal);
        return args[0] === "cli-check"
          ? { needUpdateCli: false, currentCliVersion: "1.12.1" }
          : { status: "UNCONNECTED" };
      },
    }),
    run: () =>
      assert.fail("wallet check must use injected fixed wallet runner"),
  });
  const check = await prepare(
    "wallet-check",
    { operation: "trade" },
    { signal: controller.signal },
  );
  assert.equal(check.canPreview, false);
  assert.ok(
    check.issues.some((issue) => issue.code === "WALLET_NOT_CONNECTED"),
  );
  assert.equal(calls.length, 2);
});
test("conversation runs through the model, service, protocol adapter and persisted tool card", async () => {
  const directory = mkdtempSync(`${tmpdir()}/tagclaw-chat-`),
    events = [],
    requests = [];
  const prepare = createProtocol({
    run: async (_file, args) => {
      assert.equal(args[1], "token-search");
      return {
        source: "https://bsc-api.tagai.fun/community/search?tick=AIPRO",
        data: [{ tick: "AIPRO", token: "0x" + "11".repeat(20) }],
      };
    },
  });
  let round = 0;
  const service = new Service(directory, (event) => events.push(event), {
    protocol: prepare,
    modelFetch: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      round++;
      const output =
        round === 1
          ? [
              {
                type: "function_call",
                name: "search_tokens",
                arguments: '{"query":"AIPRO"}',
                call_id: "search",
              },
            ]
          : [
              {
                type: "message",
                role: "assistant",
                content: [{ type: "output_text", text: "已找到代币。" }],
              },
            ];
      return new Response(
        `${round === 2 ? "data: " + JSON.stringify({ type: "response.output_text.delta", delta: "已找到代币。" }) + "\n\n" : ""}data: ${JSON.stringify({ type: "response.completed", response: { output } })}\n\n`,
      );
    },
  });
  service.key = "test-placeholder";
  try {
    const chat = await service.invoke("conversation.new");
    await service.invoke("chat", { id: chat.id, text: "查询 AIPRO" });
    const state = await service.invoke("bootstrap");
    assert.equal(state.conversations[0].messages.at(-1).text, "已找到代币。");
    assert.ok(
      events.some(
        (event) =>
          event.type === "card" && event.card.result.data[0].tick === "AIPRO",
      ),
    );
    assert.ok(
      requests[1].input.some(
        (item) =>
          item.type === "function_call_output" &&
          JSON.parse(item.output).data[0].tick === "AIPRO",
      ),
    );
    assert.equal(state.orders.length, 0);
  } finally {
    service.close();
    rmSync(directory, { recursive: true });
  }
});
