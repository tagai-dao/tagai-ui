import { factory, metadata, resolvePump } from "./identity-issue.mjs";
// Shared with the TagAI review entry. No caller-supplied ABI, spender or calldata.
import {
  multicall3Abi,
  decodeFunctionResult,
  parseAbi,
  encodeFunctionData,
  formatEther,
  decodeEventLog,
} from "viem";
const committee = "0xe10f967dd356504edb731612789d0d0f0ba2929f";
const registry = "0x5597e814399906095ecaa5769a40394f58e5e0cf";
export const factories = {
  interaction: "0xc4674d3fbbd201ea401a8b7e7285f956178593d8",
  trade: "0x774a48ba391a1013ae43289ebdf871618822cd67",
};
export const titles = {
  identity: "身份 NFT",
  interaction: "Social Interaction",
  trade: "Trade Curation",
};
const abi = parseAbi([
  "function createdCommunity(address) view returns (bool)",
  "function committee() view returns (address)",
  "function owner() view returns (address)",
  "function communityToken() view returns (address)",
  "function activedPools(uint256) view returns (address)",
  "function getCommunitySettingsFee() view returns (uint256)",
  "function verifyContract(address) view returns (bool)",
  "function createdPoolOfCommunity(address) view returns (bool)",
  "function adminSetPoolRatios(uint16[]) payable",
  "function adminAddPool(string,uint16[],address,bytes) payable",
  "event AdminSetPoolRatio(address[] pools,uint16[] ratios)",
]);
export function address(a) {
  if (
    typeof a !== "string" ||
    !/^0x[0-9a-f]{40}$/i.test(a) ||
    /^0x0{40}$/i.test(a)
  )
    throw Error("无效的 BSC 地址");
  return a.toLowerCase();
}
const sum = (a) => a.reduce((s, x) => s + x, 0);
const bps = (x) => Number.isInteger(x) && x >= 0 && x <= 10000;
export async function snapshot(client, token) {
  token = address(token);
  const response = await fetch(
    "https://bsc-api.tagai.fun/nutbox/communities/by-token/" + token,
    {
      signal: AbortSignal.timeout(12000),
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
    },
  );
  if (!response.ok) throw Error("Nutbox 索引不可用");
  const index = await response.json();
  if (
    !index.success ||
    index.isDel ||
    !index.community ||
    address(index.cToken) !== token ||
    !Array.isArray(index.pools)
  )
    throw Error("未找到代币对应的 Nutbox 社区，请先在 Nutbox 创建或核对社区");
  const community = address(index.community);
  const rows = index.pools.filter((p) => p.status === "OPENED");
  if (rows.length > 255 || (await client.getChainId()) !== 56)
    throw Error("网络或矿池数量异常");
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
  const read = (address, functionName, ...args) => ({
    address,
    abi,
    functionName,
    args,
  });
  const contracts = [
    read(registry, "createdCommunity", community),
    read(community, "committee"),
    read(community, "owner"),
    read(community, "communityToken"),
    read(committee, "getCommunitySettingsFee"),
    ...Object.values(factories).flatMap((f) => [
      read(committee, "verifyContract", f),
      read(f, "createdPoolOfCommunity", community),
    ]),
    ...Array.from({ length: rows.length + 1 }, (_, i) =>
      read(community, "activedPools", BigInt(i)),
    ),
  ];
  const results = await client.readContract({
    address: "0xca11bde05977b3631167028862be2a173976ca11",
    abi: multicall3Abi,
    functionName: "aggregate3",
    blockNumber,
    args: [
      contracts.map((c, i) => ({
        target: c.address,
        allowFailure: i === contracts.length - 1,
        callData: encodeFunctionData(c),
      })),
    ],
  });
  const last = results.pop();
  if (
    results.length !== contracts.length - 1 ||
    last?.success !== false ||
    (last.returnData !== "0x" &&
      last.returnData !== "0x4e487b71" + "32".padStart(64, "0")) ||
    results.some((r) => !r.success)
  )
    throw Error("链上池数量与索引不一致或合约读取失败");
  const [registered, admin, owner, asset, fee, ia, ic, ta, tc, ...ordered] =
    results.map((r, i) =>
      decodeFunctionResult({ ...contracts[i], data: r.returnData }),
    );
  if (
    !registered ||
    address(admin) !== committee ||
    address(asset) !== token ||
    address(owner) !== address(index.owner)
  )
    throw Error("社区、管理员或代币校验失败");
  const pools = ordered.map((a) => {
    const p = rows.find((p) => address(p.pool) === address(a));
    if (!p || address(p.community) !== community || !bps(p.ratio))
      throw Error("矿池索引尚未同步");
    const kind =
      Object.keys(factories).find(
        (k) => factories[k] === address(p.poolFactory),
      ) || "other";
    return { pool: address(a), kind, ratio: p.ratio };
  });
  const total = sum(pools.map((p) => p.ratio));
  if (
    ![0, 10000].includes(total) ||
    new Set(pools.map((p) => p.pool)).size !== pools.length
  )
    throw Error("矿池比例或顺序异常");
  const available = [];
  for (const [kind, allowed, created] of [
    ["interaction", ia, ic],
    ["trade", ta, tc],
  ]) {
    const count = pools.filter((p) => p.kind === kind).length;
    if (count > 1 || (count && !created)) throw Error("矿池类型与工厂不符");
    if (allowed && !created && pools.length < 255) available.push(kind);
  }
  return {
    hasIdentity: index.pools.some(
      (p) =>
        p.poolFactory?.toLowerCase() === factory ||
        p.poolType === "INDEX_BROKER_NFT",
    ),
    chainId: 56,
    token,
    community,
    owner: address(owner),
    fee: String(fee),
    feeBNB: formatEther(fee),
    pools,
    available,
    block: Number(blockNumber),
  };
}
export function fingerprint({
  token,
  community,
  owner,
  fee,
  pools,
  available,
}) {
  return JSON.stringify([
    token,
    community,
    owner,
    fee,
    pools.map((p) => [p.pool, p.kind, p.ratio]),
    available,
  ]);
}
export function transaction(s, operation, ratios, identity) {
  if (operation === "identity") {
    if (
      s.hasIdentity ||
      !Array.isArray(ratios) ||
      ratios.length !== s.pools.length + 1 ||
      ratios.at(-1) !== 0 ||
      s.pools.some((p, i) => p.ratio !== ratios[i])
    )
      throw Error("已有身份池或分配比例已变化，请重新核对");
    const meta = metadata(identity);
    return {
      to: s.community,
      value: BigInt(s.fee),
      chainId: 56,
      data: encodeFunctionData({
        abi,
        functionName: "adminAddPool",
        args: [identity.name, ratios, factory, meta],
      }),
    };
  }
  const add = operation !== "adjust";
  if (
    add &&
    (!Object.hasOwn(factories, operation) || !s.available.includes(operation))
  )
    throw Error("不能重复创建矿池");
  if (
    !Array.isArray(ratios) ||
    !ratios.every(bps) ||
    ratios.length !== s.pools.length + Number(add) ||
    sum(ratios) !== 10000
  )
    throw Error("请按链上顺序分配 10000 基点（100%）");
  if (
    !add &&
    !s.pools.some((p, i) => p.kind !== "other" && p.ratio !== ratios[i])
  )
    throw Error("社交矿池比例未改变，无需签名");
  const data = encodeFunctionData(
    add
      ? {
          abi,
          functionName: "adminAddPool",
          args: [titles[operation], ratios, factories[operation], "0x"],
        }
      : { abi, functionName: "adminSetPoolRatios", args: [ratios] },
  );
  return { to: s.community, value: BigInt(s.fee), data, chainId: 56 };
}
export async function simulate(client, draft) {
  const s = await snapshot(client, draft.token);
  if (s.owner !== draft.from || fingerprint(s) !== fingerprint(draft))
    throw Error("管理员、费用或矿池已变化，请重新检查");
  if (
    draft.operation === "identity" &&
    (await resolvePump(client, s)) !== draft.identity?.pump
  )
    throw Error("代币发行来源发生变化");
  const tx = transaction(s, draft.operation, draft.ratios, draft.identity);
  const params = { ...tx, account: s.owner, blockNumber: BigInt(s.block) };
  await client.call(params);
  const gas = await client.estimateGas(params);
  return {
    tx,
    gas: String(gas),
    gasBNB: formatEther(gas * (await client.getGasPrice())),
    block: s.block,
  };
}
export async function receipt(client, d, hash) {
  if (!/^0x[a-f0-9]{64}$/i.test(hash) || (await client.getChainId()) !== 56)
    throw Error("交易哈希或网络错误");
  const tx = await client.getTransaction({ hash });
  const expected = transaction(d, d.operation, d.ratios, d.identity);
  if (
    address(tx.from) !== d.from ||
    address(tx.to) !== d.community ||
    tx.input !== expected.data ||
    tx.value !== expected.value ||
    tx.blockNumber === null ||
    tx.blockNumber <= BigInt(d.block)
  )
    throw Error("交易尚未确认或与当前方案不符");
  const r = await client.getTransactionReceipt({ hash });
  if (
    r.blockHash !== tx.blockHash ||
    (await client.getBlockNumber({ cacheTime: 0 })) < r.blockNumber + 2n
  )
    throw Error("等待区块确认，请稍后复核");
  if (r.status === "reverted") return { reverted: true };
  const log = r.logs.find(
    (l) => address(l.address) === d.community && l.topics[0] === ratioTopic,
  );
  if (!log || r.status !== "success") throw Error("交易缺少有效的矿池比例事件");
  const { args } = decodeEventLog({ abi, ...log });
  if (
    JSON.stringify(args.ratios) !== JSON.stringify(d.ratios) ||
    args.pools.length !== d.ratios.length ||
    d.pools.some((p, i) => p.pool !== address(args.pools[i]))
  )
    throw Error("矿池事件与方案不符");
  return { addresses: args.pools.map(address), block: Number(r.blockNumber) };
}
import { toEventSelector } from "viem";
const ratioTopic = toEventSelector("AdminSetPoolRatio(address[],uint16[])");
