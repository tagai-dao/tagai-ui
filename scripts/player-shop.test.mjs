import test from "node:test";
import { decodeFunctionData, parseAbi } from "viem";
import assert from "node:assert/strict";
import { playerQuote, sameQuote, validateOrder } from "../src/utils/playerShop.mjs";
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
  input: "0xa9059cbb" + addr(3).slice(2).padStart(64, "0") + "7d".padStart(64, "0") + "a".repeat(64),
};
const batches = [];
function batch(results) {
  return async ({ multicallAddress, blockNumber, allowFailure, contracts }) => {
    assert.equal(multicallAddress.toLowerCase(), "0xca11bde05977b3631167028862be2a173976ca11");
    assert.equal(blockNumber, 8n);
    assert.equal(allowFailure, false);
    batches.push(contracts.map(({ address, functionName, args }) => [address, functionName, ...args]));
    return contracts.map(({ functionName }) => results[functionName]);
  };
}
const client = {
  getBlockNumber: async () => 8n,
  getChainId: async () => 56,
  multicall: batch({ decimals: 2 }),
};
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
  const o = { ...base, contract: addr(4), kind: "market", canApprove: true };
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
    multicall: batch(results),
    getCode: async ({ address }) =>
      "0x363d3d373d3d3d363d73" +
      (address === o.contract
        ? "156c2a877069b0e50dc5a74c7d1612d70144b4c6"
        : "2a1b1c08642ad98a691167efec7b4e43d2a1133b") +
      "5af43d82803e903d91602b57fd5bf3",
  };
  const quote = () => playerQuote(c, o);
  batches.length = 0;
  const approval = await quote();
  assert.deepEqual(batches, [
    [
      [addr(4), "factory"],
      [addr(4), "ammVault"],
      [addr(4), "communityToken"],
    ],
    [
      [addr(5), "collection"],
      [addr(5), "communityToken"],
    ],
    [
      [addr(5), "active"],
      [addr(5), "tokensPerNFT"],
      [addr(5), "quoteSpecificNativeFee"],
      [addr(2), "decimals"],
      [addr(5), "oldestTokenId"],
    ],
    [
      [addr(4), "ownerOf", 7n],
      [addr(2), "allowance", base.from, addr(5)],
    ],
  ]);
  await assert.rejects(playerQuote(c, { ...o, canApprove: false }), /授权权限/);
  const direct = { ...o, direct: true, chainId: 56, tokenId: "7" };
  Object.assign(results, {
    nativePrice: 5n,
    remainingWhitelistMints: 0n,
    communityTokenPrice: 10n,
    allowance: 10n,
  });
  const mint = await playerQuote(c, { ...direct, kind: "nftMint" });
  assert.equal(mint.tx.value, 5n);
  assert.equal(mint.tx.to, addr(4));
  Object.assign(results, {
    ownerOf: base.from,
    quoteNormalNativeFee: 1n,
    getApproved: addr(5),
    indexMiningToken: addr(2),
  });
  assert.equal((await playerQuote(c, { ...direct, kind: "nftSell" })).tx.to, addr(5));
  assert.equal(
    (await playerQuote(c, { ...direct, kind: "nutbox", method: "claimIndexRewards" })).tx.to,
    addr(4),
  );
  results.ownerOf = addr(5);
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

test("typed transfers, scoped approvals, V2 trade and IPShare calls", async () => {
  const o = {
    ...base,
    chainId: 56,
    direct: true,
    recipient: addr(3),
    token: addr(2),
    amount: "1",
    canApprove: true,
  };
  const router = "0x10ed43c718714eb63d5aa57b78b54704e256024e";
  const results = {
    decimals: 2,
    allowance: 100n,
    supportsInterface: true,
    balanceOf: 4n,
    ownerOf: base.from,
    getAmountsOut: [100n, 200n],
  };
  const c = { ...client, multicall: batch(results), getCode: async () => undefined };
  const request = (kind, params = {}) => playerQuote(c, { ...o, kind, ...params });
  const payment = await request("nativePayment");
  assert.deepEqual(payment.tx, { to: o.recipient, data: "0x", value: 10n ** 18n, chainId: 56 });
  await assert.rejects(playerQuote({ ...c, getCode: async () => "0x1234" }, { ...o, kind: "nativePayment" }));
  assert.equal((await request("erc20Transfer")).tx.data.slice(0, 10), "0xa9059cbb");
  await assert.rejects(request("erc20Transfer", { amount: "0.001" }));
  for (const standard of ["ERC-721", "ERC-1155"]) {
    const nft = await request("nftTransfer", { standard, contract: addr(4), tokenId: "7", quantity: "1" });
    assert.equal(nft.tx.data.slice(0, 10), standard === "ERC-721" ? "0x42842e0e" : "0xf242432a");
  }
  const swap = await request("erc20Trade", { side: "sell" });
  assert.equal(swap.tx.to, router);
  assert.deepEqual(batches.at(-1), [
    [router, "getAmountsOut", 100n, [o.token, "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c"]],
    [o.token, "allowance", o.from, router],
  ]);
  results.allowance = 0n;
  const approve = await request("erc20Approve");
  assert.deepEqual(
    decodeFunctionData({ abi: parseAbi(["function approve(address,uint256)"]), data: approve.tx.data })
      .args.map(String)
      .map((x) => x.toLowerCase()),
    [router, "100"],
  );
  await assert.rejects(request("erc20Approve", { canApprove: false }));
  assert.equal(
    (await request("tagai", { subject: addr(4), method: "claim" })).tx.to,
    "0x95450aad4cc195e03bb4791b7f6f04ac6d9ba922",
  );
  await assert.rejects(request("tagai", { subject: addr(4), method: "transfer" }));
  await assert.rejects(playerQuote({ ...c, multicall: async () => [] }, { ...o, kind: "erc20Transfer" }));
  await assert.rejects(playerQuote({ ...c, getChainId: async () => 1 }, { ...o, kind: "nativePayment" }));
});
