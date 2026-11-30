import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { Tasks } from "../runtime/tasks.mjs";
const input = {
  tick: "AIPRO",
  direction: "above",
  threshold: 1,
  minutes: 1,
  expiresHours: 1,
};
test("pause then resume cannot publish a price result fetched before the pause", async () => {
  const store = new Store(":memory:");
  let resolve;
  const tasks = new Tasks(
    store,
    { get: () => new Promise((r) => (resolve = r)) },
    () => assert.fail("old request must not notify"),
  );
  const row = tasks.create(input),
    pending = tasks.tick();
  tasks.set(row.id, "paused");
  tasks.set(row.id, "active");
  resolve({ data: { priceUsd: 2 } });
  await pending;
  assert.equal(store.get("task", row.id).status, "active");
  assert.equal(store.get("task", row.id).lastPrice, null);
  store.close();
});
test("expiry while a fetch is pending prevents notification", async () => {
  const store = new Store(":memory:");
  let resolve;
  const tasks = new Tasks(
    store,
    { get: () => new Promise((r) => (resolve = r)) },
    () => assert.fail("expired task must not notify"),
  );
  const row = tasks.create(input),
    pending = tasks.tick();
  store.put("task", {
    ...store.get("task", row.id),
    expiresAt: Date.now() - 1,
  });
  resolve({ data: { priceUsd: 2 } });
  await pending;
  assert.equal(store.get("task", row.id).status, "expired");
  store.close();
});
test("task create does not allow model-supplied storage identifiers or execution state", () => {
  const store = new Store(":memory:"),
    tasks = new Tasks(store, {});
  const existing = tasks.create(input);
  const next = tasks.create({
    ...input,
    id: existing.id,
    status: "cancelled",
    expiresAt: 0,
  });
  assert.notEqual(next.id, existing.id);
  assert.equal(store.list("task").length, 2);
  assert.equal(next.status, "active");
  store.close();
});
