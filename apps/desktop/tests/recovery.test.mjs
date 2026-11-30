import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { Orders } from "../runtime/orders.mjs";
const from = "0x" + "11".repeat(20),
  to = "0x" + "22".repeat(20),
  hash = "0x" + "aa".repeat(32);
test("unknown order recovery requires exact chain transaction identity, not just a hash", async () => {
  const store = new Store(":memory:");
  const row = store.put("order", {
    status: "UNKNOWN",
    createdAt: Date.now(),
    payload: { transaction: { from, to, data: "0x12345678", value: "12" } },
  });
  const orders = new Orders(store, {}, () => {});
  let actual = { from, to, data: "0x12345678", value: 12n, blockNumber: 1 };
  const provider = {
    getNetwork: async () => ({ chainId: 56n }),
    getTransaction: async () => actual,
    getBlock: async () => ({ timestamp: Math.floor(Date.now() / 1000) }),
  };
  actual = { ...actual, to: from };
  await assert.rejects(orders.attachHash(row.id, hash, provider), /不一致/);
  assert.equal(store.get("order", row.id).status, "UNKNOWN");
  actual = { ...actual, to };
  await orders.attachHash(row.id, hash, provider);
  assert.equal(store.get("order", row.id).status, "BROADCASTED");
  assert.equal(store.get("order", row.id).txHash, hash);
  store.close();
});
test("chain receipt polling confirms transactions without ever rebroadcasting", async () => {
  const store = new Store(":memory:");
  store.put("order", { status: "BROADCASTED", txHash: hash });
  const orders = new Orders(
    store,
    { execute: () => assert.fail("never rebroadcast") },
    async (command) => {
      assert.equal(command, "receipt");
      return { status: "CONFIRMED" };
    },
  );
  await orders.pollReceipts();
  assert.equal(store.list("order")[0].status, "CONFIRMED");
  store.close();
});
test("unsupported database schema is rejected without overwriting its version", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs"),
    { tmpdir } = await import("node:os"),
    { DatabaseSync } = await import("node:sqlite");
  const directory = mkdtempSync(`${tmpdir()}/tagclaw-schema-`),
    file = `${directory}/test.sqlite`;
  const store = new Store(file);
  store.db.exec("PRAGMA user_version=2");
  store.close();
  assert.throws(() => new Store(file), /更新版本/);
  const db = new DatabaseSync(file);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
  db.close();
  rmSync(directory, { recursive: true });
});
