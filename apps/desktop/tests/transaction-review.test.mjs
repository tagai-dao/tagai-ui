import test from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { transactionReview } from "../runtime/transaction-review.mjs";
import { tradeUnits } from "../vendor/tagclaw/scripts/lib/trade-units.mjs";
import {
  Snapshot,
  MULTICALL_ABI,
} from "../vendor/tagclaw/scripts/lib/snapshot.mjs";
import { MULTICALL3 } from "../vendor/tagclaw/scripts/lib/deployment.mjs";
const token = "0x" + "11".repeat(20),
  spender = "0x" + "22".repeat(20);
const abi = new Interface([
  "function decimals() view returns(uint8)",
  "function symbol() view returns(string)",
  "function approve(address,uint256)",
  "function setApprovalForAll(address,bool)",
]);
function order(side = "sell") {
  return {
    plan: {
      token,
      tradeUnits: {
        side,
        token: { address: token, decimals: 6, symbol: "USDx" },
      },
    },
    payload: {
      review: {
        quote: {
          amountIn: "1250000",
          minimumOut: "2000000000000000",
          expectedOut: "3000000000000000",
          slippageBps: 200,
        },
      },
      transaction: { to: token, value: "0" },
    },
  };
}
const fields = (o) => Object.fromEntries(transactionReview(o));
test("trades show bounded human units without floats; unverified token metadata never supplies decimals", () => {
  const o = order();
  assert.equal(fields(o)["支付数量"], "1.25 USDx (ERC20)");
  assert.equal(fields(o)["最低获得"], "0.002 BNB");
  o.plan.tradeUnits.side = "buy";
  assert.equal(fields(o)["支付数量"], "0.00000000000125 BNB");
  o.plan.tradeUnits.token.address = spender;
  assert.equal(fields(o)["最低获得"], "2000000000000000（原始单位）");
});
test("approval and allowance reset show exact spender and no prospective swap output; collection scope explicit", () => {
  const o = order();
  o.plan.action = "approve-agent-wrapper";
  o.payload.rebuildAfterConfirmation = true;
  o.payload.transaction.data = abi.encodeFunctionData("approve", [
    spender,
    1250000,
  ]);
  assert.equal(fields(o)["被授权地址"], spender);
  assert.equal(fields(o)["授权额度"], "1.25 USDx (ERC20)");
  assert.equal(fields(o)["预计获得"], undefined);
  o.payload.transaction.data = abi.encodeFunctionData("approve", [spender, 0]);
  assert.match(fields(o)["授权额度"], /撤销/);
  o.payload.transaction.data = abi.encodeFunctionData("setApprovalForAll", [
    spender,
    true,
  ]);
  o.plan.action = "approve-erc1155-pool";
  assert.match(fields(o)["权限范围"], /所有代币 ID/);
});
test("trade unit conversion uses exact token decimals from anchored BSC Multicall; failed child cannot be replaced by an individual RPC", async () => {
  const m = new Interface(MULTICALL_ABI);
  let fail = false,
    reads = 0;
  const snap = new Snapshot(
    {
      call: async ({ to, data, blockTag }) => {
        reads++;
        assert.equal(to, MULTICALL3);
        assert.equal(blockTag, 110);
        const [items] = m.decodeFunctionData("aggregate3", data);
        assert.deepEqual(
          items.map((x) => x.target),
          [MULTICALL3, token, token],
        );
        assert.deepEqual(
          items.map((x) => x.callData),
          [
            m.encodeFunctionData("getBlockNumber"),
            abi.encodeFunctionData("decimals"),
            abi.encodeFunctionData("symbol"),
          ],
        );
        return m.encodeFunctionResult("aggregate3", [
          [
            [true, m.encodeFunctionResult("getBlockNumber", [110])],
            [!fail, fail ? "0x" : abi.encodeFunctionResult("decimals", [6])],
            [true, abi.encodeFunctionResult("symbol", ["USDx"])],
          ],
        ]);
      },
    },
    { number: 110 },
  );
  const input = {
    token,
    side: "sell",
    amountDecimal: "9007199254740993.000001",
  };
  const result = await tradeUnits(snap, input);
  assert.equal(result.input.amount, "9007199254740993000001");
  assert.equal(result.asset.decimals, 6);
  assert.equal(result.input.amountDecimal, undefined);
  fail = true;
  await assert.rejects(tradeUnits(snap, input), /SUBCALL_FAILED/);
  assert.equal(reads, 2);
});
