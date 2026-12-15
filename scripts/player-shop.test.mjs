import test from "node:test";
import assert from "node:assert/strict";
import {
  playerQuote,
  sameQuote,
  validateOrder,
} from "../src/utils/playerShop.mjs";
const addr = (n) => "0x" + String(n).repeat(40);
const base = { accountId: "17", from: addr(1), expires: Date.now() + 500000 };
const item = {
  ...base,
  kind: "item",
  token: addr(2),
  recipient: addr(3),
  checkout: "a".repeat(64),
  price: "1.25",
  sku: "wing",
  input:
    "0xa9059cbb" +
    addr(3).slice(2).padStart(64, "0") +
    "7d".padStart(64, "0") +
    "a".repeat(64),
};
const client = { getBlockNumber: async () => 8n, readContract: async () => 2 };
test("only the expected BSC transfer and checkout suffix can be signed", async () => {
  const { tx } = await playerQuote(client, item);
  assert.deepEqual(tx, {
    to: item.token,
    data: item.input,
    value: 0n,
    chainId: 56,
  });
  for (const patch of [
    { price: "1.26" },
    { input: item.input + "00" },
    { recipient: addr(5) },
    { expires: 0 },
    { checkout: "abc" },
    { kind: "draw" },
  ])
    await assert.rejects(playerQuote(client, { ...item, ...patch }));
  assert.throws(() => validateOrder({ ...item, accountId: "-1" }));
});
test("validated identity pool, exact allowance, inventory and fee drift", async () => {
  const o = { ...base, contract: addr(4), kind: "market" };
  const results = {
    factory: "0x835e047d4be6548e95f2cbb9ac02d62efa2508a0",
    communityToken: addr(2),
    ammVault: addr(5),
    collection: o.contract,
    active: true,
    ownerOf: addr(5),
    tokensPerNFT: 100n,
    decimals: 2,
    allowance: 0n,
    oldestTokenId: 7n,
    quoteSpecificNativeFee: 2n,
  };
  const c = {
    ...client,
    readContract: async ({ functionName }) => results[functionName],
    getCode: async ({ address }) =>
      "0x363d3d373d3d3d363d73" +
      (address === o.contract
        ? "156c2a877069b0e50dc5a74c7d1612d70144b4c6"
        : "2a1b1c08642ad98a691167efec7b4e43d2a1133b") +
      "5af43d82803e903d91602b57fd5bf3",
  };
  const quote = () => playerQuote(c, o);
  const approval = await quote();
  assert.equal(approval.approval, true);
  assert.equal(BigInt("0x" + approval.tx.data.slice(-64)), 100n);
  results.allowance = 100n;
  const buy = await quote();
  assert.equal(buy.tx.to, addr(5));
  assert.equal(buy.tx.value, 2n);
  assert.ok(!sameQuote(buy, approval));
  results.quoteSpecificNativeFee++;
  assert.ok(!sameQuote(buy, await quote()));
  results.collection = addr(6);
  await assert.rejects(quote());
});
