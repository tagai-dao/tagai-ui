import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { Agent, tools } from "../runtime/model.mjs";
const response = (events) =>
  new Response(
    new ReadableStream({
      start(controller) {
        const value = events
          .map((event) => `data: ${JSON.stringify(event)}\n\n`)
          .join("");
        // Include chunk boundaries inside UTF-8 and SSE frames.
        const bytes = new TextEncoder().encode(value);
        for (let i = 0; i < bytes.length; i += 7)
          controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    }),
  );
test("model streams text, round-trips tool results, persists usage without exposing key", async () => {
  const store = new Store(":memory:"),
    events = [],
    requests = [];
  let calls = 0;
  const agent = new Agent({
    store,
    getKey: async () => "secret-for-test",
    emit: (e) => events.push(e),
    invoke: async (name, args) => {
      calls++;
      assert.equal(name, "search_tokens");
      assert.equal(args.query, "AIPRO");
      return { source: "public", data: { token: "0x1" } };
    },
    fetcher: async (url, options) => {
      requests.push(JSON.parse(options.body));
      return requests.length === 1
        ? response([
            {
              type: "response.completed",
              response: {
                output: [
                  {
                    type: "function_call",
                    name: "search_tokens",
                    arguments: '{"query":"AIPRO"}',
                    call_id: "call1",
                  },
                ],
                usage: { input_tokens: 20, output_tokens: 10 },
              },
            },
          ])
        : response([
            { type: "response.output_text.delta", delta: "已查询。" },
            {
              type: "response.completed",
              response: {
                output: [
                  {
                    type: "message",
                    role: "assistant",
                    content: [{ type: "output_text", text: "已查询。" }],
                  },
                ],
                usage: { input_tokens: 30, output_tokens: 5 },
              },
            },
          ]);
    },
  });
  await agent.chat("one", "查询 AIPRO");
  assert.equal(calls, 1);
  assert.equal(store.list("usage").length, 2);
  assert.ok(
    requests[1].input.some((item) => item.type === "function_call_output"),
  );
  assert.equal(
    store.get("conversation", "one").messages.at(-1).text,
    "已查询。",
  );
  assert.ok(events.some((e) => e.type === "delta"));
  assert.ok(
    !JSON.stringify(store.list("conversation")).includes("secret-for-test"),
  );
  assert.ok(!tools.some((tool) => /execute|shell/.test(tool.name)));
  store.close();
});
test("incomplete model stream never counts as a successful answer", async () => {
  const store = new Store(":memory:");
  const agent = new Agent({
    store,
    getKey: async () => "key",
    emit: () => {},
    invoke: () => assert.fail(),
    fetcher: async () =>
      response([{ type: "response.output_text.delta", delta: "unfinished" }]),
  });
  await assert.rejects(agent.chat("one", "hello"), /连接中断/);
  assert.equal(agent.runs.size, 0);
  assert.equal(store.get("conversation", "one").messages.length, 1);
  store.close();
});
test("agent stops at eight model rounds and records tool failures as results", async () => {
  const store = new Store(":memory:");
  let count = 0;
  const agent = new Agent({
    store,
    getKey: async () => "key",
    emit: () => {},
    invoke: async () => {
      throw new Error("bad token");
    },
    fetcher: async () => {
      count++;
      return response([
        {
          type: "response.completed",
          response: {
            output: [
              {
                type: "function_call",
                name: "token_price",
                arguments: "{}",
                call_id: String(count),
              },
            ],
          },
        },
      ]);
    },
  });
  await assert.rejects(agent.chat("one", "hello"), /8 轮/);
  assert.equal(count, 8);
  assert.equal(
    store.get("conversation", "one").messages.at(-1).result.error,
    "bad token",
  );
  store.close();
});
