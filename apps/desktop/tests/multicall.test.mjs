import { test } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import {
  Snapshot,
  call,
  MULTICALL_ABI,
} from "../vendor/tagclaw/scripts/lib/snapshot.mjs";
import { MULTICALL3 } from "../vendor/tagclaw/scripts/lib/deployment.mjs";
const iface = new ethers.Interface(MULTICALL_ABI),
  target = "0x1111111111111111111111111111111111111111",
  abi = ["function totalSupply() view returns(uint256)"];
test("all contract chunks and dependent reads use verified Multicall3 at the pinned block", async () => {
  const requests = [];
  const provider = {
    getNetwork: async () => ({ chainId: 56n }),
    getBlock: async () => ({
      number: 123,
      hash: "0x" + "ab".repeat(32),
      timestamp: 100,
    }),
    getCode: async (address, block) => {
      assert.equal(address, MULTICALL3);
      assert.equal(block, 123);
      return "0x1234";
    },
    call: async (request) => {
      requests.push(request);
      assert.equal(request.to, MULTICALL3);
      assert.equal(request.blockTag, 123);
      const [calls] = iface.decodeFunctionData("aggregate3", request.data);
      assert.equal(calls[0].target, MULTICALL3);
      const rows = calls.map((entry, index) => ({
        success: true,
        returnData:
          index === 0
            ? iface.encodeFunctionResult("getBlockNumber", [123])
            : new ethers.Interface(abi).encodeFunctionResult(
                "totalSupply",
                [99],
              ),
      }));
      assert.ok(
        calls
          .slice(1)
          .every((entry) => entry.target === ethers.getAddress(target)),
      );
      return iface.encodeFunctionResult("aggregate3", [rows]);
    },
  };
  const snapshot = await Snapshot.open(provider);
  const result = await snapshot.read(
    Array.from({ length: 40 }, () => call(target, abi, "totalSupply")),
  );
  await snapshot.read([call(target, abi, "totalSupply")]);
  assert.equal(requests.length, 3);
  assert.equal(result.length, 40);
  assert.equal(result[0], 99n);
});
test("missing required child results fail closed without individual RPC fallback", async () => {
  const snapshot = new Snapshot(
    {
      call: async () =>
        iface.encodeFunctionResult("aggregate3", [
          [
            {
              success: true,
              returnData: iface.encodeFunctionResult("getBlockNumber", [123]),
            },
            { success: false, returnData: "0x" },
          ],
        ]),
    },
    { number: 123 },
  );
  await assert.rejects(
    snapshot.read([call(target, abi, "totalSupply")]),
    /SUBCALL_FAILED/,
  );
});
