import { test } from "node:test";
import assert from "node:assert/strict";
import { accountAssets } from "../runtime/account-assets.mjs";
import { Interface } from "ethers";
import { coreBalances } from "../vendor/tagclaw/scripts/lib/account-core-balances.mjs";
import {
  Snapshot,
  MULTICALL_ABI,
} from "../vendor/tagclaw/scripts/lib/snapshot.mjs";
import {
  MULTICALL3,
  SETTLEMENT,
  WBNB,
} from "../vendor/tagclaw/scripts/lib/deployment.mjs";
import { ERC20_BALANCE_ABI } from "../vendor/tagclaw/scripts/lib/erc20-abi.mjs";
import { readForBscAddress } from "../runtime/wallet.mjs";
test("Binance balance and history reads reject a switched external account", async () => {
  const a = "0x" + "a".repeat(40),
    b = "0x" + "b".repeat(40);
  let current = a;
  const wallet = {
    address: async () => [{ binanceChainId: 56, address: current }],
  };
  assert.equal(await readForBscAddress(wallet, a, async () => 42), 42);
  await assert.rejects(
    readForBscAddress(wallet, a, async () => {
      current = b;
      return "wrong wallet";
    }),
    /切换/,
  );
  await assert.rejects(
    readForBscAddress(wallet, a, () => assert.fail("unexpected query")),
    /切换/,
  );
  await assert.rejects(
    readForBscAddress(wallet, undefined, () => assert.fail()),
    /确认/,
  );
});
const walletAddress = "0x" + "a".repeat(40);
function fixture(address = walletAddress) {
  const s = { account: { id: "12", walletAddress: address } };
  return { session: s, state: () => s, verified: async () => s };
}
test("portfolio uses TagAI binding without wallet CLI, hides zero tokens and preserves precision", async () => {
  const data = await accountAssets(fixture(), async (url, options) => {
    assert.ok(url.endsWith(walletAddress));
    assert.equal(options.headers.Authorization, undefined);
    return Response.json({
      wallet: walletAddress,
      block: 123,
      state: "ready",
      assets: [
        {
          kind: "native",
          assetId: "native",
          symbol: "BNB",
          raw: "1",
          amount: "0.000000000000000001",
        },
        { kind: "erc20", raw: "0" },
      ],
    });
  });
  assert.equal(data.assets.length, 1);
  assert.equal(data.assets[0].amount, "0.000000000000000001");
  assert.equal(
    (await accountAssets(fixture(null), () => assert.fail())).state,
    "unbound",
  );
});
test("direct portfolio: BSC deployment and one anchored Multicall, exact amounts and decimals; required failures reject", async () => {
  const mc = new Interface(MULTICALL_ABI),
    erc = new Interface(ERC20_BALANCE_ABI);
  let broken = false,
    calls = 0;
  const provider = {
    getNetwork: async () => ({ chainId: 56n }),
    getCode: async (a, b) => {
      assert.equal(a, MULTICALL3);
      assert.equal(b, 88);
      return "0x11";
    },
    getBlock: async () => ({
      number: 88,
      timestamp: 100,
      hash: "0x" + "ab".repeat(32),
    }),
    call: async ({ to, data, blockTag }) => {
      calls++;
      assert.equal(to, MULTICALL3);
      assert.equal(blockTag, 88);
      const [children] = mc.decodeFunctionData("aggregate3", data);
      assert.deepEqual(
        children.map((c) => c.target),
        [MULTICALL3, MULTICALL3, SETTLEMENT, SETTLEMENT, WBNB, WBNB],
      );
      const names = [
        "getBlockNumber",
        "getEthBalance",
        "balanceOf",
        "decimals",
        "balanceOf",
        "decimals",
      ];
      const rows = children.map((c, i) => {
        const abi = i < 2 ? mc : erc,
          name = names[i];
        const args = abi.decodeFunctionData(name, c.callData);
        if (name === "balanceOf" || name === "getEthBalance")
          assert.equal(args[0].toLowerCase(), walletAddress);
        return broken && i === 3
          ? [false, "0x"]
          : [
              true,
              abi.encodeFunctionResult(name, [
                [88, 1n, 123456789012345678901n, 6, 0n, 18][i],
              ]),
            ];
      });
      return mc.encodeFunctionResult("aggregate3", [rows]);
    },
  };
  const snap = await Snapshot.open(provider);
  const result = await coreBalances(snap, { address: walletAddress });
  assert.deepEqual(
    result.assets.map((a) => a.amount),
    ["0.000000000000000001", "123456789012345.678901", "0.0"],
  );
  assert.equal(calls, 1);
  assert.equal(result.chainId, 56);
  broken = true;
  await assert.rejects(
    coreBalances(snap, { address: walletAddress }),
    /SUBCALL_FAILED/,
  );
});
test("failed community snapshot is not zero; loss of direct RPC keeps the index; rejected identity never queries either source", async () => {
  const i = fixture();
  const core = {
    wallet: walletAddress,
    chainId: 56,
    blockNumber: 45,
    blockTimestamp: 100,
    assets: ["BNB", "USDT", "WBNB"].map((symbol) => ({ symbol })),
  };
  const data = await accountAssets(
    i,
    () => new Response(null, { status: 503 }),
    async (a) => {
      assert.equal(a, walletAddress);
      return core;
    },
  );
  assert.equal(data.state, "unavailable");
  assert.equal(data.core.block, 45);
  assert.equal(data.coreUnavailable, false);
  const index = {
    wallet: walletAddress,
    state: "ready",
    block: 41,
    assets: [],
  };
  const other = await accountAssets(
    i,
    () => Response.json(index),
    async () => {
      throw Error("offline");
    },
  );
  assert.equal(other.block, 41);
  assert.equal(other.core, null);
  assert.equal(other.coreUnavailable, true);
  await assert.rejects(
    accountAssets(
      i,
      () => new Response(null, { status: 503 }),
      async () => ({ ...core, wallet: "0x" + "b".repeat(40) }),
    ),
    /未能确认/,
  );
  const denied = {
    verified: async () => {
      throw Error("登录已过期");
    },
  };
  await assert.rejects(
    accountAssets(
      denied,
      () => assert.fail(),
      () => assert.fail(),
    ),
    /登录已过期/,
  );
});
test("pending is not zero and a concurrent identity switch discards the old account", async () => {
  const i = fixture(),
    data = { wallet: walletAddress, state: "pending", assets: [] };
  assert.equal(
    (await accountAssets(i, () => Response.json(data))).state,
    "pending",
  );
  await assert.rejects(
    accountAssets(i, () => {
      i.session = null;
      return Response.json(data);
    }),
    /变更/,
  );
});
