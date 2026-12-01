import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
import { Orders } from "../runtime/orders.mjs";
import { orderState, orderTimeline } from "../src/order-timeline.mjs";

test("confirmed receipts produce one durable conversation feedback event across repeat polls and recovery", async () => {
  const store = new Store(":memory:");
  try {
    const orders = new Orders(store, {}, () => {});
    const row = store.put("order", {
      id: "done",
      conversationId: "chat",
      status: "BROADCASTED",
      txHash: "0x" + "aa".repeat(32),
      plan: { action: "sell" },
    });
    await orders.acceptReceipt(row, { status: "CONFIRMED", blockNumber: 123 });
    await orders.acceptReceipt(row, { status: "CONFIRMED", blockNumber: 123 });
    orders.recover();
    const feedback = store.list("order_event");
    assert.equal(feedback.length, 1);
    assert.match(feedback[0].text, /交易成功.*链上确认/);
    assert.match(feedback[0].text, /123/);
    assert.equal(feedback[0].conversationId, "chat");
  } finally {
    store.close();
  }
});
test("expired previews lose execution permission; timed-out executions retain unknown status and cannot be expired away", async () => {
  const store = new Store(":memory:");
  try {
    const orders = new Orders(
      store,
      { execute: () => assert.fail("must not submit") },
      () => assert.fail("must not query expired plan"),
    );
    store.put("order", {
      id: "old",
      conversationId: "chat",
      status: "PREVIEW",
      fingerprint: "old",
      plan: { expiresAt: 1 },
    });
    store.put("order", {
      id: "uncertain",
      conversationId: "chat",
      status: "UNKNOWN",
      plan: { expiresAt: 1 },
    });
    orders.recover();
    orders.expirePreviews();
    assert.equal(store.get("order", "old").status, "EXPIRED");
    assert.equal(store.get("order", "uncertain").status, "UNKNOWN");
    await assert.rejects(orders.execute("old", "old"), /预览无效/);
    assert.equal(
      store.list("order_event").filter((e) => e.orderId === "old").length,
      1,
    );
    assert.match(
      store.list("order_event").find((e) => e.orderId === "uncertain").text,
      /不能据此认定交易失败/,
    );
  } finally {
    store.close();
  }
});
test("chat cards stay at their creation time even after later status changes; other conversations stay isolated", () => {
  const old = {
    id: "old",
    conversationId: "c",
    createdAt: 10,
    status: "PREVIEW",
    plan: { expiresAt: 1 },
    updatedAt: 10000,
  };
  const fresh = {
    id: "new",
    conversationId: "c",
    createdAt: 30,
    status: "PREVIEW",
    plan: { expiresAt: 60 },
  };
  const timeline = orderTimeline(
    [
      { role: "user", text: "sell", at: 5 },
      { role: "user", text: "new quote", at: 20 },
    ],
    [fresh, old, { id: "foreign", conversationId: "else", createdAt: 40 }],
    [{ id: "receipt", conversationId: "c", at: 40, text: "confirmed" }],
    "c",
  );
  assert.deepEqual(
    timeline.map((e) => e.id),
    ["message:0", "order:old", "message:1", "order:new", "event:receipt"],
  );
  assert.equal(orderState(old, 1001), "EXPIRED");
  assert.equal(orderState(fresh, 1001), "PREVIEW");
  assert.equal(orderState({ ...old, status: "UNKNOWN" }, 1001), "UNKNOWN");
});
