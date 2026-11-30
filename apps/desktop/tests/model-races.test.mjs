import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { Agent } from "../runtime/model.mjs";
test("duplicate chat requests are locked while the credential lookup is pending", async () => {
  const store = new Store(":memory:");
  let resolve;
  const agent = new Agent({
    store,
    getKey: () => new Promise((r) => (resolve = r)),
    emit: () => {},
    fetcher: () => assert.fail("cancelled run must not call model"),
    invoke: () => assert.fail(),
  });
  const first = agent.chat("one", "hello");
  await assert.rejects(agent.chat("one", "duplicate"), /仍在运行/);
  agent.cancel("one");
  resolve("dummy");
  await assert.rejects(first, /abort/i);
  assert.equal(agent.runs.size, 0);
  assert.equal(store.get("conversation", "one"), null);
  store.close();
});
test("credential lookup failures do not permanently lock the conversation", async () => {
  const store = new Store(":memory:");
  const agent = new Agent({
    store,
    getKey: async () => {
      throw new Error("unavailable");
    },
    emit: () => {},
    invoke: () => assert.fail(),
  });
  await assert.rejects(agent.chat("one", "hello"), /unavailable/);
  assert.equal(agent.runs.size, 0);
  store.close();
});
