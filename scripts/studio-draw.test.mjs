import test from "node:test";
import assert from "node:assert/strict";
import {
  encodeAbiParameters,
  encodeEventTopics,
  decodeFunctionData,
} from "viem";
import { core, multicallAddress } from "../src/utils/begbetQuote.mjs";
import {
  drawState,
  prepareClaim,
  abi,
  orderKey,
} from "../src/utils/studioDraw.mjs";
const wallet = "0x" + "a".repeat(40),
  collection = "0x" + "b".repeat(40),
  hash = "0x" + "c".repeat(64);
test("linked wallet and core receipt, pending, separate keep, ownership, transfer and refund", async () => {
  let status = 1,
    holder = core,
    buyer = wallet;
  const client = {
    getChainId: async () => 56,
    getBlockNumber: async () => 22n,
    getTransactionReceipt: async () => ({
      from: wallet,
      to: core,
      status: "success",
      blockNumber: 19n,
      logs: [
        {
          address: core,
          topics: encodeEventTopics({
            abi,
            eventName: "AcquisitionRequested",
            args: { purchaser: wallet, requestId: 2n },
          }),
          data: encodeAbiParameters(
            [{ type: "uint256" }, { type: "uint256" }],
            [1n, 9n],
          ),
        },
      ],
    }),
    multicall: async (params) => {
      assert.equal(params.multicallAddress, multicallAddress);
      assert.equal(params.allowFailure, false);
      assert.equal(params.blockNumber, 22n);
      const [c] = params.contracts;
      assert.equal(c.address, c.functionName === "ownerOf" ? collection : core);
      return [
        {
          acquisitions: [buyer, 1n, 1n, 3n, status],
          listings: [collection, core, wallet, 42n],
          ownerOf: holder,
        }[c.functionName],
      ];
    },
    call: async () => ({}),
  };
  const read = () => drawState(client, wallet, hash);
  assert.equal((await read()).phase, "pending");
  status = 2;
  const claim = await read();
  assert.equal(claim.phase, "claim");
  const tx = await prepareClaim(client, wallet, hash, claim);
  assert.equal(tx.value, 0n);
  assert.equal(
    decodeFunctionData({ abi, data: tx.data }).functionName,
    "keepNFT",
  );
  holder = wallet;
  assert.equal((await read()).phase, "owned");
  await assert.rejects(prepareClaim(client, wallet, hash, claim));
  holder = collection;
  assert.equal((await read()).phase, "check");
  status = 4;
  assert.equal((await read()).phase, "refund");
  buyer = collection;
  await assert.rejects(read());
  await assert.rejects(drawState(client, collection, hash));
  assert.notEqual(orderKey(wallet), orderKey(collection));
});
