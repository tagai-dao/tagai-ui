import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { TagAI } from "../runtime/api.mjs";
import { Tasks } from "../runtime/tasks.mjs";
import { Orders } from "../runtime/orders.mjs";
import { runJson } from "../runtime/process.mjs";

test("SQLite persists tasks, conversations and orders across a database reopen", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs"),
    { tmpdir } = await import("node:os");
  const directory = mkdtempSync(`${tmpdir()}/tagclaw-store-`);
  let store = new Store(`${directory}/test.sqlite`);
  const row = store.put("order", { status: "UNKNOWN", txHash: "0xhash" });
  store.close();
  store = new Store(`${directory}/test.sqlite`);
  assert.equal(store.get("order", row.id).status, "UNKNOWN");
  store.close();
  rmSync(directory, { recursive: true });
});
test("503 preserves same-query cache and marks stale; no cache is never an empty list", async () => {
  let available = true;
  const api = new TagAI(async (url) => ({
    ok: available,
    status: available ? 200 : 503,
    json: async () =>
      url.pathname.includes("getETHPrice")
        ? 500
        : { rows: [{ token: "0xabc", price: 0.002, marketCap: 10 }] },
  }));
  const first = await api.get("catalog", { sort: "new", pages: 0 });
  assert.equal(first.data.rows[0].priceUsd, 1);
  available = false;
  const cached = await api.get("catalog", { sort: "new", pages: 0 });
  assert.equal(cached.stale, true);
  assert.equal(cached.fetchedAt, first.fetchedAt);
  await assert.rejects(
    api.get("catalog", { sort: "trending", pages: 0 }),
    /503/,
  );
});
test("USD quote failure leaves USD unknown, including null market-cap data", async () => {
  const api = new TagAI(async (url) => ({
    ok: !url.pathname.includes("getETHPrice"),
    status: 503,
    json: async () => ({ token: "0xabc", price: 1, marketCap: null }),
  }));
  const value = await api.get("detail", { tick: "A" });
  assert.equal(value.data.priceUsd, null);
  assert.equal(value.data.marketCapUsd, null);
});
test("monitors notify only once, never execute; cancellation wins an in-flight result", async () => {
  const store = new Store(":memory:");
  let resolve,
    notifications = 0;
  const tasks = new Tasks(
    store,
    {
      get: () =>
        new Promise((r) => {
          resolve = r;
        }),
    },
    () => notifications++,
  );
  const first = tasks.create({
    tick: "AIPRO",
    direction: "above",
    threshold: 1,
    minutes: 1,
    expiresHours: 1,
  });
  const pending = tasks.tick();
  tasks.set(first.id, "cancelled");
  resolve({ data: { priceUsd: 2 } });
  await pending;
  assert.equal(store.get("task", first.id).status, "cancelled");
  assert.equal(notifications, 0);
  tasks.api = { get: async () => ({ data: { priceUsd: 2 } }) };
  tasks.create({
    tick: "B",
    direction: "above",
    threshold: 1,
    minutes: 1,
    expiresHours: 1,
  });
  await tasks.tick();
  await tasks.tick();
  assert.equal(notifications, 1);
  store.close();
});
test("unknown/expired USD data cannot trigger a price monitor", async () => {
  const store = new Store(":memory:");
  const tasks = new Tasks(
    store,
    { get: async () => ({ data: { price: 999 }, stale: true }) },
    () => assert.fail("must not notify"),
  );
  const row = tasks.create({
    tick: "A",
    direction: "above",
    threshold: 1,
    minutes: 1,
    expiresHours: 1,
  });
  await tasks.tick();
  assert.match(store.get("task", row.id).error, /USD/);
  store.close();
});
test("paper mode records a hypothetical result without signing or claiming execution", async () => {
  const store = new Store(":memory:");
  const tasks = new Tasks(store, {
    get: async () => ({ data: { priceUsd: 2 }, source: "verified-api" }),
  });
  tasks.create({
    tick: "AIPRO",
    direction: "above",
    threshold: 1,
    minutes: 1,
    expiresHours: 1,
    mode: "paper",
    paperUsd: 100,
  });
  await tasks.tick();
  const [record] = store.list("paper");
  assert.equal(record.status, "SIMULATED");
  assert.equal(record.estimatedTokens, 50);
  assert.equal(store.list("order").length, 0);
  store.close();
});
const sender = "0x1111111111111111111111111111111111111111",
  target = "0x2222222222222222222222222222222222222222";
function plan() {
  const now = Math.floor(Date.now() / 1000);
  return {
    kind: "unsigned-transaction-plan",
    chainId: 56,
    blockNumber: 1,
    blockHash: "0x" + "11".repeat(32),
    blockTimestamp: now,
    expiresAt: now + 120,
    transactions: [
      {
        chainId: 56,
        from: sender,
        to: target,
        value: "100",
        data: "0x12345678",
      },
    ],
  };
}
function setupOrders(
  execute = async () => ({ txHash: "0x" + "ab".repeat(32) }),
) {
  const store = new Store(":memory:");
  const wallet = {
    status: async () => ({ status: "CONNECTED" }),
    address: async () => ({
      addresses: [{ binanceChainId: "56", address: sender }],
    }),
    preview: async () => ({
      requestId: "private-request",
      simulationResult: { ok: true },
    }),
    execute,
  };
  const orders = new Orders(store, wallet, async (command) =>
    command === "wallet-check" ? { canPreview: true } : plan(),
  );
  return { store, wallet, orders };
}
test("execute requires matching user-reviewed preview; duplicate execute never broadcasts twice", async () => {
  let broadcasts = 0;
  const { store, orders } = setupOrders(async () => {
    broadcasts++;
    return { txHash: "0x" + "ab".repeat(32) };
  });
  const row = await orders.preview({
    operation: "trade",
    input: { token: target },
  });
  assert.equal(row.preview.requestId, undefined);
  await assert.rejects(orders.execute(row.id, "changed"), /预览/);
  await orders.execute(row.id, row.fingerprint);
  await assert.rejects(orders.execute(row.id, row.fingerprint), /预览/);
  assert.equal(broadcasts, 1);
  store.close();
});
test("timeout persists UNKNOWN and blocks another preview, including after restart recovery", async () => {
  const { store, orders } = setupOrders(async () => {
    throw new Error("timeout");
  });
  const row = await orders.preview({ input: { token: target } });
  await assert.rejects(orders.execute(row.id, row.fingerprint), /timeout/);
  assert.equal(store.get("order", row.id).status, "UNKNOWN");
  await assert.rejects(orders.preview({ input: { token: target } }), /待处理/);
  store.put("order", { id: "crashed", status: "EXECUTING" });
  orders.recover();
  assert.equal(store.get("order", "crashed").status, "UNKNOWN");
  store.close();
});
test("sender change and daily budget prevent execution before broadcasting", async () => {
  const { store, wallet, orders } = setupOrders(() =>
    assert.fail("must not execute"),
  );
  const row = await orders.preview({ input: { token: target } });
  wallet.address = async () => ({
    addresses: [{ binanceChainId: "56", address: target }],
  });
  await assert.rejects(orders.execute(row.id, row.fingerprint), /钱包已变化/);
  wallet.address = async () => ({
    addresses: [{ binanceChainId: "56", address: sender }],
  });
  store.put("settings", { id: "main", dailyWei: "99" });
  await assert.rejects(orders.preview({ input: { token: target } }), /上限/);
  store.close();
});
test("concurrent preview calls cannot race past wallet operation guard", async () => {
  const { store, orders, wallet } = setupOrders();
  let release;
  wallet.preview = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const first = orders.preview({ input: { token: target } });
  await assert.rejects(
    orders.preview({ input: { token: target } }),
    /正在进行/,
  );
  for (let i = 0; i < 8; i++) await Promise.resolve();
  release({ requestId: "one" });
  await first;
  store.close();
});
test("a preview created yesterday still reserves today’s budget when executed today", async () => {
  const { store, orders } = setupOrders();
  const row = await orders.preview({ input: { token: target } });
  store.put("order", {
    ...store.get("order", row.id),
    createdAt: Date.now() - 86400000,
  });
  await orders.execute(row.id, row.fingerprint);
  const executed = store.get("order", row.id);
  assert.ok(executed.executedAt > Date.now() - 1000);
  store.put("settings", { id: "main", dailyWei: "150" });
  assert.throws(() => orders.checkBudget("100"), /上限/);
  store.close();
});
test("invalidation during preflight prevents execute and cannot overwrite INVALIDATED", async () => {
  const { store, orders } = setupOrders(() =>
    assert.fail("invalidated preview must not execute"),
  );
  try {
    const row = await orders.preview({ input: { token: target } });
    const prepare = orders.prepare;
    orders.prepare = async (...args) => {
      orders.invalidatePreviews("wallet changed");
      return prepare(...args);
    };
    await assert.rejects(orders.execute(row.id, row.fingerprint), /失效/);
    assert.equal(store.get("order", row.id).status, "INVALIDATED");
  } finally {
    store.close();
  }
});
test("invalidation during preview cannot resurrect a stale transaction card", async () => {
  const { store, orders, wallet } = setupOrders();
  try {
    wallet.preview = async () => {
      orders.invalidatePreviews("paused");
      return { requestId: "fake-test-preview" };
    };
    await assert.rejects(
      orders.preview({ input: { token: target } }),
      /钱包状态/,
    );
    assert.equal(store.list("order").length, 0);
  } finally {
    store.close();
  }
});
test("expiration during readiness checks prevents broadcasting", async () => {
  const { store, orders } = setupOrders(() =>
    assert.fail("expired quotes must not broadcast"),
  );
  const row = await orders.preview({ input: { token: target } });
  const prepare = orders.prepare;
  const now = Date.now;
  let calls = 0;
  orders.prepare = async (...args) => {
    calls++;
    const result = await prepare(...args);
    Date.now = () => now() + 600000;
    return result;
  };
  try {
    await assert.rejects(
      orders.execute(row.id, row.fingerprint),
      /PLAN_EXPIRED/,
    );
  } finally {
    Date.now = now;
    store.close();
  }
  assert.equal(calls, 1);
});
test("process runner uses stdin JSON, bounds duration and supports cancellation", async () => {
  const result = await runJson(
    process.execPath,
    [
      "-e",
      "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(s))",
    ],
    { input: { text: "$(do-not-execute)" } },
  );
  assert.equal(result.text, "$(do-not-execute)");
  await assert.rejects(
    runJson(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
      timeoutMs: 30,
    }),
    /超时/,
  );
});
