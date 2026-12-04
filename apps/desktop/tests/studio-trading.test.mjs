import test from "node:test";
import assert from "node:assert/strict";
import { Service } from "../runtime/service.mjs";

test("Studio executes only matching spot previews under a current autonomous grant", async () => {
  const row = {
    id: "order",
    from: "wallet",
    conversationId: "studio:project",
    intent: { operation: "trade" },
  };
  const identity = {
    grant: "wallet",
    autonomous: false,
    checkGrant(address) {
      assert.equal(address, this.grant);
    },
  };
  let broadcastCheck;
  const ctx = {
    store: { get: () => row },
    identity,
    orders: {
      execute(id, fingerprint, check) {
        assert.equal(id, row.id);
        assert.equal(fingerprint, "preview");
        broadcastCheck = check;
      },
    },
  };
  const run = (scope = "project") =>
    Service.prototype.invoke.call(ctx, "studio.toolInternal", {
      scope,
      name: "execute_trade",
      input: { id: "order", fingerprint: "preview" },
    });
  await assert.rejects(run(), /自主交易/);
  identity.autonomous = true;
  await assert.rejects(run("other"), /本项目/);
  row.intent.operation = "create";
  await assert.rejects(run(), /现货交易/);
  row.intent.operation = "trade";
  await run();
  identity.grant = null;
  assert.throws(broadcastCheck, /自主交易/);
});
