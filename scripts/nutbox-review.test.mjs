import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, token, owner, community, hash } from "./nutbox-fixture.mjs";
import { parseReview, signReview } from "../src/utils/nutbox-review.mjs";
import { snapshot } from "../src/utils/nutbox-protocol.mjs";
import { toFunctionSelector } from "viem";
const encode = (d) => Buffer.from(JSON.stringify(d)).toString("base64url");
async function fixture(t) {
  const { client, state } = setup(t);
  const draft = parseReview(
    encode({
      ...(await snapshot(client, token)),
      from: owner,
      accountId: "12",
      operation: "interaction",
      ratios: [10000],
      v: 1,
      expires: Date.now() + 50000,
      bridge: { port: 55442, nonce: "a".repeat(64) },
    }),
  );
  const steps = [];
  return {
    state,
    steps,
    params: {
      client,
      draft,
      authorize: async () => steps.push("auth"),
      notify: async (action) => steps.push(action),
      send: async (tx, opts) => {
        assert.equal(tx.to, community);
        assert.equal(tx.from, owner);
        assert.equal(tx.chainId, 56);
        assert.equal(tx.value, 1n);
        assert.equal(
          tx.data.slice(0, 10),
          toFunctionSelector("adminAddPool(string,uint16[],address,bytes)"),
        );
        assert.equal(opts.uiOptions.showWalletUIs, true);
        steps.push("sign");
        return { hash };
      },
      record: (h) => steps.push(h),
    },
  };
}
test("review constructs only the expected operation and reserves before signing", async (t) => {
  const { params, steps } = await fixture(t);
  await signReview(params);
  assert.deepEqual(steps, [
    "auth",
    "auth",
    "reserve",
    "auth",
    "sign",
    hash,
    "submitted",
    "complete",
  ]);
});
test("reject malformed or stale review, no signature on changed fee or failed local authorization", async (t) => {
  const { state, steps, params } = await fixture(t);
  for (const patch of [
    { operation: "transfer" },
    { ratios: [1] },
    { chainId: 1 },
    { expires: 1 },
    { bridge: { port: 22 } },
  ])
    assert.throws(() => parseReview(encode({ ...params.draft, ...patch })));
  state.fee = 2n;
  await assert.rejects(signReview(params));
  state.fee = 1n;
  await assert.rejects(
    signReview({
      ...params,
      notify: async () => {
        throw Error("no desktop");
      },
    }),
  );
  assert.ok(!steps.includes("sign"));
});
test("explicit rejection releases reservation, ambiguous timeout never does", async (t) => {
  const { params, steps } = await fixture(t);
  await assert.rejects(
    signReview({
      ...params,
      send: async () => {
        throw { code: 4001 };
      },
    }),
  );
  assert.equal(steps.at(-1), "rejected");
  await assert.rejects(
    signReview({
      ...params,
      send: async () => {
        throw Error("timeout");
      },
    }),
  );
  assert.equal(steps.filter((s) => s === "rejected").length, 1);
});
