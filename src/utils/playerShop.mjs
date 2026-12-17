import { encodeFunctionData, parseAbi, parseUnits, formatUnits, formatEther, maxUint256 } from "viem";
import { BSC_CHAIN } from "../config/chains.ts";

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
  "function getApproved(uint256) view returns(address)",
  "function active() view returns(bool)",
  "function quoteSpecificNativeFee() view returns(uint256)",
  "function quoteNormalNativeFee() view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
  "function buySpecificNFT(uint256) payable",
  "function sellNFT(uint256) payable",
  "function nativePrice() view returns(uint256)",
  "function communityTokenPrice() view returns(uint256)",
  "function remainingWhitelistMints(address) view returns(uint256)",
  "function mint(uint256) payable returns(uint256)",
  "function supportsInterface(bytes4) view returns(bool)",
  "function balanceOf(address,uint256) view returns(uint256)",
  "function safeTransferFrom(address,address,uint256)",
  "function safeTransferFrom(address,address,uint256,uint256,bytes)",
  "function indexMiningToken() view returns(address)",
  "function stakeIndexMining(uint256,uint256)",
  "function unstakeIndexMining(uint256,uint256)",
  "function claimIndexRewards(uint256)",
  "function claim(address)",
  "function redeem(address)",
  "function stake(address,uint256)",
  "function unstake(address,uint256)",
  "function getAmountsOut(uint256,address[]) view returns(uint256[])",
  "function swapExactETHForTokens(uint256,address[],address,uint256) payable returns(uint256[])",
  "function swapExactTokensForETH(uint256,uint256,address[],address,uint256) returns(uint256[])",
]);
const factory = "0x835e047d4be6548e95f2cbb9ac02d62efa2508a0";
const pools = ["156c2a877069b0e50dc5a74c7d1612d70144b4c6", "1ccecded84c825e413f1849fdf55423d07dc9ab6"];
const vault = "2a1b1c08642ad98a691167efec7b4e43d2a1133b";
const router = BSC_CHAIN.dex.v2Router.toLowerCase();
const wrapped = BSC_CHAIN.wrappedNative.toLowerCase();
const direct = [
  "nativePayment",
  "nftPurchase",
  "nftSell",
  "nftMint",
  "nftTransfer",
  "erc20Approve",
  "erc20Trade",
  "erc20Transfer",
  "nutbox",
  "tagai",
];
const address = (v) => typeof v === "string" && /^0x[a-f0-9]{40}$/.test(v) && BigInt(v) > 65535n;

function units(value, decimals, allowZero = false) {
  if (
    typeof value !== "string" ||
    !/^(0|[1-9][0-9]{0,77})(\.[0-9]{1,36})?$/.test(value) ||
    !Number.isInteger(decimals) ||
    decimals < 0 ||
    decimals > 36 ||
    (value.split(".")[1]?.length ?? 0) > decimals
  )
    throw Error("金额或代币精度不符");
  const n = parseUnits(value, decimals);
  if ((!allowZero && n === 0n) || n >= maxUint256) throw Error("金额超出范围");
  return n;
}
export function validateOrder(o) {
  if (
    !o ||
    !(o.direct ? direct : ["item", "market", "draw"]).includes(o.kind) ||
    !address(o.from) ||
    !/^\d{1,20}$/.test(o.accountId) ||
    !Number.isSafeInteger(o.expires) ||
    o.expires <= Date.now() ||
    o.expires > Date.now() + 600000
  )
    throw Error("订单无效或已过期");
  if (o.direct && o.chainId !== 56) throw Error("请核对 BSC 网络");
  if (
    ["item", "nativePayment", "erc20Transfer", "nftTransfer"].includes(o.kind) &&
    (!address(o.recipient) || o.recipient === o.from)
  )
    throw Error("请核对收款地址");
  if ((o.kind === "item" || o.kind.startsWith("erc20")) && !address(o.token)) throw Error("无效代币");
  if (o.kind === "item" && (!/^[a-f0-9]{64}$/.test(o.checkout) || !/^[a-z0-9_-]{1,48}$/.test(o.sku)))
    throw Error("商品参数错误");
  if ((o.kind.startsWith("nft") || ["market", "draw", "nutbox"].includes(o.kind)) && !address(o.contract))
    throw Error("集合无效");
  return o;
}

function plan(label, summary, to, data, value = 0n) {
  return { label, summary, tx: { to, data, value, chainId: 56 } };
}
const encode = (functionName, ...args) => encodeFunctionData({ abi, functionName, args });
function approval(o, token, spender, limit, decimals, intermediate = true) {
  if (!o.canApprove || limit >= maxUint256) throw Error("需要单独的 ERC20 限额授权权限");
  const label = limit === 0n ? "清零旧额度" : "确认代币授权";
  const summary = "允许 " + spender + " 使用 " + formatUnits(limit, decimals) + " 枚代币 " + token;
  return {
    ...plan(label, summary, token, encode("approve", spender, limit)),
    approval: intermediate,
    erc20Approval: true,
  };
}

function snapshot(client, blockNumber) {
  return async (...calls) => {
    const results = await client.multicall({
      multicallAddress: BSC_CHAIN.multiConfig.multicallAddress,
      blockNumber,
      allowFailure: false,
      contracts: calls.map(([address, functionName, ...args]) => ({ address, abi, functionName, args })),
    });
    if (results.length !== calls.length || results.some((v) => v == null)) throw Error("链上核验结果不完整");
    return results;
  };
}

async function fungibleQuote(o, read) {
  const token = o.token;
  const [decimals] = await read([token, "decimals"]);
  const buying = o.kind === "erc20Trade" && o.side === "buy";
  const amount = units(
    o.kind === "item" ? o.price : o.amount,
    buying ? 18 : decimals,
    o.kind === "erc20Approve",
  );
  if (o.kind === "item" || o.kind === "erc20Transfer") {
    const data = encode("transfer", o.recipient, amount) + (o.kind === "item" ? o.checkout : "");
    if (o.kind === "item" && data !== o.input) throw Error("订单金额或收款方不符");
    return plan(
      o.kind === "item" ? "购买道具 " + o.sku : "确认代币转移",
      formatUnits(amount, decimals) + " 枚 · " + token + " → " + o.recipient,
      token,
      data,
    );
  }
  if (o.kind === "erc20Approve") {
    const [existing] = await read([token, "allowance", o.from, router]);
    if (existing === amount) throw Error("当前额度已匹配");
    if (existing && amount) throw Error("请先将 PancakeSwap V2 旧额度清零");
    return approval(o, token, router, amount, decimals, false);
  }
  if (!["buy", "sell"].includes(o.side) || token === wrapped) throw Error("交易方向或代币无效");
  const buy = buying;
  const input = amount;
  const path = buy ? [wrapped, token] : [token, wrapped];
  const [quote, allowance] = await read(
    [router, "getAmountsOut", input, path],
    ...(!buy ? [[token, "allowance", o.from, router]] : []),
  );
  if (quote.length !== 2 || quote[0] !== input || quote[1] <= 0n) throw Error("无效兑换报价");
  if (!buy && allowance < input) return approval(o, token, router, allowance ? 0n : input, decimals);
  const minimum = (quote[1] * 995n) / 1000n;
  if (!minimum) throw Error("最少到账金额过低");
  const deadline = BigInt(Math.floor(o.expires / 1000));
  const data = buy
    ? encode("swapExactETHForTokens", minimum, path, o.from, deadline)
    : encode("swapExactTokensForETH", input, minimum, path, o.from, deadline);
  const spent = buy ? o.amount + " BNB" : o.amount + " 枚 " + token;
  const received = buy ? formatUnits(minimum, decimals) + " 枚 " + token : formatEther(minimum) + " BNB";
  return plan(
    "确认 PancakeSwap V2 兑换",
    spent + " → 最少收到 " + received + " · 滑点 0.5%",
    router,
    data,
    buy ? input : 0n,
  );
}

async function transferNft(o, read) {
  const { from, contract, recipient, standard } = o;
  if (!["ERC-721", "ERC-1155"].includes(standard)) throw Error("NFT 标准无效");
  const single = standard === "ERC-721";
  const id = units(o.tokenId, 0, true);
  const count = units(o.quantity, 0);
  const [supported, balance] = await read(
    [contract, "supportsInterface", single ? "0x80ac58cd" : "0xd9b67a26"],
    single ? [contract, "ownerOf", id] : [contract, "balanceOf", from, id],
  );
  if (!supported || (single ? balance.toLowerCase() !== from || count !== 1n : balance < count))
    throw Error("NFT 标准、所有权或余额不符");
  const args = single ? [from, recipient, id] : [from, recipient, id, count, "0x"];
  return plan(
    "确认 NFT 转移",
    standard + " #" + id + " × " + count + " → " + recipient,
    contract,
    encode("safeTransferFrom", ...args),
  );
}

function tagaiQuote(o) {
  const labels = { stake: "质押", unstake: "解除质押", redeem: "赎回", claim: "领取收益" };
  if (!address(o.subject) || !Object.hasOwn(labels, o.method)) throw Error("无效的 IPShare 操作");
  const amount = ["stake", "unstake"].includes(o.method) ? [units(o.amount, 18)] : [];
  return plan(
    "IPShare · " + labels[o.method],
    "主体 " + o.subject + (amount.length ? " · " + o.amount + " 份" : ""),
    BSC_CHAIN.contracts.ipshare3.toLowerCase(),
    encode(o.method, o.subject, ...amount),
  );
}

async function miningQuote(o, read) {
  const id = units(o.tokenId, 0, true);
  const pool = o.contract;
  const [owner, token] = await read([pool, "ownerOf", id], [pool, "indexMiningToken"]);
  if (owner.toLowerCase() !== o.from) throw Error("请使用本人持有的 NFT");
  if (o.method === "claimIndexRewards")
    return plan("领取 Nutbox 挖矿奖励", "身份 NFT #" + id, pool, encode(o.method, id));
  if (!["stakeIndexMining", "unstakeIndexMining"].includes(o.method)) throw Error("不支持的挖矿操作");
  const [decimals, allowance] = await read([token, "decimals"], [token, "allowance", o.from, pool]);
  const amount = units(o.amount, decimals);
  const stake = o.method === "stakeIndexMining";
  if (stake && allowance < amount) return approval(o, token, pool, allowance ? 0n : amount, decimals);
  return plan(
    stake ? "确认 Nutbox 质押" : "确认 Nutbox 解押",
    "身份 NFT #" + id + " · " + o.amount + " 枚 " + token,
    pool,
    encode(o.method, id, amount),
  );
}

async function poolQuote(o, client, blockNumber, read) {
  const pool = o.contract;
  const clone = async (address) =>
    /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/.exec(
      await client.getCode({ address, blockNumber }),
    )?.[1];
  if (!pools.includes(await clone(pool))) throw Error("未支持的身份池");
  const [issuer, ammAddress, currency] = await read(
    [pool, "factory"],
    [pool, "ammVault"],
    [pool, "communityToken"],
  );
  const amm = ammAddress.toLowerCase(),
    token = currency.toLowerCase();
  if (issuer.toLowerCase() !== factory || !address(token) || (await clone(amm)) !== vault)
    throw Error("身份池来源无效");
  const [collection, payment] = await read([amm, "collection"], [amm, "communityToken"]);
  if (collection.toLowerCase() !== pool || payment.toLowerCase() !== token) throw Error("身份池不匹配");
  if (o.kind === "nutbox") return miningQuote(o, read);
  if (o.kind === "nftMint") {
    const [price, bnb, free, decimals, allowance] = await read(
      [pool, "communityTokenPrice"],
      [pool, "nativePrice"],
      [pool, "remainingWhitelistMints", o.from],
      [token, "decimals"],
      [token, "allowance", o.from, pool],
    );
    if (!free && !bnb) throw Error("仅白名单可铸造");
    if (allowance < price) return approval(o, token, pool, allowance ? 0n : price, decimals);
    const value = free ? 0n : bnb;
    return plan(
      "确认铸造身份 NFT",
      formatUnits(price, decimals) + " 枚 " + token + " + " + formatEther(value) + " BNB",
      pool,
      encode("mint", 0n),
      value,
    );
  }
  const sell = o.kind === "nftSell";
  const [active, amount, fee, decimals, oldest] = await read(
    [amm, "active"],
    [amm, "tokensPerNFT"],
    [amm, sell ? "quoteNormalNativeFee" : "quoteSpecificNativeFee"],
    [token, "decimals"],
    ...(o.kind === "market" ? [[amm, "oldestTokenId"]] : []),
  );
  const id = o.kind === "market" ? oldest : units(o.tokenId, 0, true);
  if (!active || !id || !amount) throw Error("身份池未启用或库存不足");
  const [owner, approved] = await read(
    [pool, "ownerOf", id],
    sell ? [pool, "getApproved", id] : [token, "allowance", o.from, amm],
  );
  if (owner.toLowerCase() !== (sell ? o.from : amm)) throw Error("NFT 持有地址不匹配");
  if (sell && approved.toLowerCase() !== amm) {
    return {
      ...plan("仅授权此 NFT", "授权 AMM " + amm + " 转移 NFT #" + id, pool, encode("approve", amm, id)),
      approval: true,
    };
  }
  if (!sell && approved < amount) return approval(o, token, amm, approved ? 0n : amount, decimals);
  const label = (sell ? "卖出身份 NFT #" : "购买身份 NFT #") + id;
  const summary =
    (sell ? "收到 " : "支付 ") +
    formatUnits(amount, decimals) +
    " 枚 " +
    token +
    " · 另付 " +
    formatEther(fee) +
    " BNB · AMM " +
    amm;
  return {
    ...plan(label, summary, amm, encode(sell ? "sellNFT" : "buySpecificNFT", id), fee),
    id: String(id),
  };
}

export async function playerQuote(client, o) {
  validateOrder(o);
  if ((await client.getChainId()) !== 56) throw Error("请切换到 BSC");
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
  const read = snapshot(client, blockNumber);
  if (o.kind === "nativePayment") {
    const code = await client.getCode({ address: o.recipient, blockNumber });
    if (code && code !== "0x") throw Error("BNB 支付仅支持普通钱包");
    return plan("确认 BNB 支付", o.amount + " BNB → " + o.recipient, o.recipient, "0x", units(o.amount, 18));
  }
  if (o.kind === "item" || o.kind.startsWith("erc20")) return fungibleQuote(o, read);
  if (o.kind === "nftTransfer") return transferNft(o, read);
  if (o.kind === "tagai") return tagaiQuote(o);
  if (o.kind === "draw") throw Error("请使用抽取入口");
  return poolQuote(o, client, blockNumber, read);
}

export const sameQuote = (a, b) =>
  a?.label === b.label &&
  a.summary === b.summary &&
  a.tx.to === b.tx.to &&
  a.tx.value === b.tx.value &&
  a.tx.data === b.tx.data;
