import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "../runtime/wallet.mjs";
test("wallet CLI operations are serialized and a failed command does not poison the queue", async () => {
  let active = 0,
    max = 0,
    calls = 0;
  const wallet = new Wallet({
    binary: "/test/official-cli.js",
    run: async (_file, args) => {
      active++;
      max = Math.max(max, active);
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      if (args.includes("address")) throw new Error("address unavailable");
      return { status: "UNCONNECTED" };
    },
  });
  const results = await Promise.allSettled([
    wallet.status(),
    wallet.address(),
    wallet.status(),
  ]);
  assert.equal(max, 1);
  assert.equal(calls, 3);
  assert.equal(results[1].status, "rejected");
  assert.equal(results[2].status, "fulfilled");
});
test("cancelling an operation while it is queued returns promptly and never starts the CLI", async () => {
  let release,
    calls = 0;
  const wallet = new Wallet({
    binary: "/test/official-cli.js",
    run: async () => {
      calls++;
      return new Promise((resolve) => (release = resolve));
    },
  });
  const first = wallet.status();
  await Promise.resolve();
  const controller = new AbortController(),
    second = wallet.balance({ signal: controller.signal });
  controller.abort();
  await assert.rejects(second, /取消/);
  release({ status: "UNCONNECTED" });
  await first;
  await wallet.queue;
  assert.equal(calls, 1);
});
