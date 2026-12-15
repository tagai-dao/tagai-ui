import {
  encodeFunctionData,
  parseAbi,
  parseUnits,
  formatUnits,
  formatEther,
} from "viem";
const abi = parseAbi([
  "function transfer(address,uint256) returns(bool)",
  "function decimals() view returns(uint8)",
  "function factory() view returns(address)",
  "function ammVault() view returns(address)",
  "function communityToken() view returns(address)",
  "function collection() view returns(address)",
  "function tokensPerNFT() view returns(uint256)",
  "function oldestTokenId() view returns(uint256)",
  "function ownerOf(uint256) view returns(address)",
  "function active() view returns(bool)",
  "function quoteSpecificNativeFee() view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
  "function buySpecificNFT(uint256) payable",
]);
const address = (v) =>
  typeof v === "string" && /^0x[a-f0-9]{40}$/.test(v) && BigInt(v) !== 0n;
const factory = "0x835e047d4be6548e95f2cbb9ac02d62efa2508a0";
const pools = [
  "156c2a877069b0e50dc5a74c7d1612d70144b4c6",
  "1ccecded84c825e413f1849fdf55423d07dc9ab6",
];
const vault = "2a1b1c08642ad98a691167efec7b4e43d2a1133b";
export function validateOrder(o) {
  if (
    !o ||
    !["item", "market", "draw"].includes(o.kind) ||
    !address(o.from) ||
    !/^\d{1,20}$/.test(o.accountId) ||
    !Number.isSafeInteger(o.expires) ||
    o.expires <= Date.now() ||
    o.expires > Date.now() + 600000
  )
    throw Error("订单无效或已过期");
  if (o.kind === "item") {
    if (
      !address(o.token) ||
      !address(o.recipient) ||
      !/^[a-f0-9]{64}$/.test(o.checkout) ||
      !/^[a-z0-9_-]{1,48}$/.test(o.sku) ||
      !/^\d{1,78}(\.\d{1,36})?$/.test(o.price)
    )
      throw Error("商品参数错误");
  } else if (!address(o.contract)) throw Error("集合无效");
  return o;
}
export async function playerQuote(client, o) {
  validateOrder(o);
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
  const read = async (address, functionName, ...args) =>
    client.readContract({ address, abi, functionName, args, blockNumber });
  const encode = (functionName, ...args) =>
    encodeFunctionData({ abi, functionName, args });
  const tx = (to, data, value = 0n) => ({ to, data, value, chainId: 56 });
  if (o.kind === "item") {
    const decimals = Number(await read(o.token, "decimals"));
    if (
      decimals > 36 ||
      ((o.price.split(".")[1] || "").length &&
        o.price.split(".")[1].length !== decimals)
    )
      throw Error("代币精度不符");
    const units = parseUnits(o.price, decimals);
    const data = encode("transfer", o.recipient, units) + o.checkout;
    if (units <= 0n || data !== o.input) throw Error("订单金额或收款方不符");
    return {
      label: "购买道具 " + o.sku,
      summary: o.price + " 枚 · " + o.token + " → " + o.recipient,
      tx: tx(o.token, data),
    };
  }
  if (o.kind !== "market") throw Error("无效操作");
  const pool = o.contract;
  const clone = async (address) =>
    /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/.exec(
      await client.getCode({ address, blockNumber }),
    )?.[1];
  if (
    !pools.includes(await clone(pool)) ||
    (await read(pool, "factory")).toLowerCase() !== factory
  )
    throw Error("未支持的身份池");
  const amm = (await read(pool, "ammVault")).toLowerCase();
  if (
    (await clone(amm)) !== vault ||
    (await read(amm, "collection")).toLowerCase() !== pool ||
    !(await read(amm, "active"))
  )
    throw Error("AMM 未启用或不匹配");
  const token = (await read(pool, "communityToken")).toLowerCase();
  if (
    !address(token) ||
    (await read(amm, "communityToken")).toLowerCase() !== token
  )
    throw Error("底池代币不匹配");
  const [id, amount, fee, allowance, decimals] = await Promise.all([
    read(amm, "oldestTokenId"),
    read(amm, "tokensPerNFT"),
    read(amm, "quoteSpecificNativeFee"),
    read(token, "allowance", o.from, amm),
    read(token, "decimals"),
  ]);
  if (!id || !amount || (await read(pool, "ownerOf", id)).toLowerCase() !== amm)
    throw Error("暂无可购买库存");
  const approval = allowance < amount;
  const limit = allowance === 0n ? amount : 0n;
  return {
    id: String(id),
    approval,
    label: approval
      ? limit
        ? "授权本次所需额度"
        : "清零旧额度"
      : "购买身份 NFT #" + id,
    summary:
      "NFT #" +
      id +
      " · " +
      formatUnits(amount, decimals) +
      " 枚 " +
      token +
      " + " +
      formatEther(fee) +
      " BNB · AMM " +
      amm,
    tx: approval
      ? tx(token, encode("approve", amm, limit))
      : tx(amm, encode("buySpecificNFT", id), fee),
  };
}
export const sameQuote = (a, b) =>
  a?.label === b.label &&
  a.summary === b.summary &&
  a.tx.to === b.tx.to &&
  a.tx.value === b.tx.value &&
  a.tx.data === b.tx.data;
