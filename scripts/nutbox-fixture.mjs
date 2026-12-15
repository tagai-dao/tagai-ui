import assert from "node:assert/strict";
import { encodeAbiParameters, toEventSelector, toFunctionSelector } from "viem";
const addr = (n) => "0x" + n.repeat(40);
export const owner = addr("1"),
  token = addr("2"),
  community = addr("3"),
  pool = addr("4"),
  hash = "0x" + "a".repeat(64);
export const social = "0xc4674d3fbbd201ea401a8b7e7285f956178593d8";
const result = (type, value) => ({
  success: true,
  returnData: encodeAbiParameters([{ type }], [value]),
});
export function setup(t) {
  const state = { block: 100n, pools: [], fee: 1n };
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(
      url,
      "https://bsc-api.tagai.fun/nutbox/communities/by-token/" + token,
    );
    return Response.json({
      success: true,
      community,
      owner,
      cToken: token,
      pools: state.pools,
    });
  });
  const client = {
    getChainId: async () => 56,
    getBlockNumber: async () => state.block,
    readContract: async ({
      args: [calls],
      address,
      functionName,
      blockNumber,
    }) => {
      assert.equal(address, "0xca11bde05977b3631167028862be2a173976ca11");
      assert.equal(functionName, "aggregate3");
      assert.equal(blockNumber, state.block);
      assert.equal(
        calls[0].target,
        "0x5597e814399906095ecaa5769a40394f58e5e0cf",
      );
      assert.equal(calls[6].target, social);
      assert.equal(
        calls[8].target,
        "0x774a48ba391a1013ae43289ebdf871618822cd67",
      );
      assert.deepEqual(
        calls.map((c) => c.callData.slice(0, 10)),
        [
          "createdCommunity(address)",
          "committee()",
          "owner()",
          "communityToken()",
          "getCommunitySettingsFee()",
          "verifyContract(address)",
          "createdPoolOfCommunity(address)",
          "verifyContract(address)",
          "createdPoolOfCommunity(address)",
          ...Array(state.pools.length + 1).fill("activedPools(uint256)"),
        ].map((s) => toFunctionSelector(s)),
      );
      assert.ok(calls.slice(0, -1).every((c) => !c.allowFailure));
      assert.equal(calls.at(-1).allowFailure, true);
      return [
        result("bool", true),
        result("address", "0xe10f967dd356504edb731612789d0d0f0ba2929f"),
        result("address", owner),
        result("address", token),
        result("uint256", state.fee),
        result("bool", true),
        result("bool", !!state.pools.length),
        result("bool", true),
        result("bool", false),
        ...state.pools.map((p) => result("address", p.pool)),
        { success: false, returnData: "0x" },
      ];
    },
    call: async (tx) => {
      assert.equal(tx.to, community);
      assert.equal(tx.account, owner);
      state.tx = tx;
    },
    estimateGas: async () => 200000n,
    getGasPrice: async () => 10n,
    getStorageAt: async () => "0x2710",
    getTransaction: async () => ({
      from: owner,
      to: community,
      input: state.tx.data,
      value: 1n,
      blockNumber: 101n,
      blockHash: hash,
    }),
    getTransactionReceipt: async () => ({
      status: "success",
      blockNumber: 101n,
      blockHash: hash,
      logs: [
        {
          address: community,
          topics: [toEventSelector("AdminSetPoolRatio(address[],uint16[])")],
          data: encodeAbiParameters(
            [{ type: "address[]" }, { type: "uint16[]" }],
            [[pool], [10000]],
          ),
        },
      ],
    }),
    waitForTransactionReceipt: async () => {},
  };
  return { client, state };
}
