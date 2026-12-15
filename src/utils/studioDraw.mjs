import { parseAbi, encodeFunctionData, decodeEventLog } from "viem";
import { core, multicallAddress, readDrawQuote } from "./begbetQuote.mjs";

export const abi = parseAbi([
  "function collectionWhitelisted(address) view returns(bool)",
  "function acquire(uint256,uint256) payable returns(uint256)",
  "function acquisitions(uint256) view returns(address,uint256,uint256,uint256,uint8)",
  "function listings(uint256) view returns(address,address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint64,uint8)",
  "function keepNFT(uint256)",
  "function ownerOf(uint256) view returns(address)",
  "event AcquisitionRequested(uint256 indexed requestId,address indexed purchaser,uint256 acquisitionFee,uint256 totalWeight)",
]);
const lower = (x) => x.toLowerCase();
export const orderKey = (wallet) =>
  "studio-draw:56:" + lower(core) + ":" + lower(wallet);
const hashOK = (s) => /^0x[0-9a-f]{64}$/i.test(s);
function read(client, blockNumber, address, functionName, ...args) {
  return client
    .multicall({
      multicallAddress,
      blockNumber,
      allowFailure: false,
      contracts: [{ abi, address, functionName, args }],
    })
    .then((r) => r[0]);
}
export async function quote(client, wallet, contract) {
  if ((await client.getChainId()) !== 56) throw Error("请使用 BSC 网络");
  const q = await readDrawQuote(client, wallet);
  if (
    !(await read(
      client,
      q.blockNumber,
      core,
      "collectionWhitelisted",
      contract,
    ))
  )
    throw Error("该集合尚未获共享池准入");
  if (q.price[2] <= 0n || q.minimum <= 0n) throw Error("当前共享池不可抽取");
  return q;
}
export async function drawState(client, wallet, hash) {
  if (!hashOK(hash) || (await client.getChainId()) !== 56)
    throw Error("请核对交易哈希和网络");
  const r = await client.getTransactionReceipt({ hash });
  if (lower(r.from) !== wallet || lower(r.to) !== lower(core))
    throw Error("交易与登录钱包或 Begbet 不符");
  if (r.status === "reverted") return { phase: "reverted" };
  if (r.status !== "success") throw Error("等待链上确认");
  const requests = [];
  for (const log of r.logs) {
    if (lower(log.address) !== lower(core)) continue;
    try {
      const e = decodeEventLog({ abi, data: log.data, topics: log.topics });
      if (
        e.eventName === "AcquisitionRequested" &&
        lower(e.args.purchaser) === wallet
      )
        requests.push(e.args.requestId);
    } catch {}
  }
  if (requests.length !== 1) throw Error("需要该钱包单次抽取的交易哈希");
  const block = await client.getBlockNumber({ cacheTime: 0 });
  if (block < r.blockNumber + 2n) return { phase: "pending" };
  const [buyer, , , listing, status] = await read(
    client,
    block,
    core,
    "acquisitions",
    requests[0],
  );
  if (lower(buyer) !== wallet) throw Error("抽取请求不属于当前钱包");
  if ([3, 4].includes(status)) return { phase: "refund" };
  if (status !== 2 || !listing) return { phase: "pending" };
  const [collection, , purchaser, id] = await read(
    client,
    block,
    core,
    "listings",
    listing,
  );
  const holder = await read(client, block, collection, "ownerOf", id);
  const phase =
    lower(holder) === wallet
      ? "owned"
      : lower(purchaser) === wallet && lower(holder) === lower(core)
        ? "claim"
        : "check";
  return {
    phase,
    collection: lower(collection),
    tokenId: String(id),
    listing,
    block,
  };
}
export async function prepareDraw(client, wallet, contract, accepted) {
  const q = await quote(client, wallet, contract);
  if (
    !accepted ||
    q.price.some((x, i) => x !== accepted.price[i]) ||
    q.minimum !== accepted.minimum ||
    q.gasPrice !== accepted.gasPrice
  )
    throw Error("报价发生变化，请刷新后再次确认");
  if (q.balance <= q.price[2]) throw Error("钱包 BNB 不足，需预留网络费");
  const tx = {
    chainId: 56,
    to: core,
    from: wallet,
    value: q.price[2],
    gasPrice: q.gasPrice,
    data: encodeFunctionData({
      abi,
      functionName: "acquire",
      args: [q.price[0], q.minimum],
    }),
  };
  await client.call({ ...tx, account: wallet });
  return tx;
}
export async function prepareClaim(client, wallet, hash, accepted) {
  const s = await drawState(client, wallet, hash);
  if (
    s.phase !== "claim" ||
    s.listing !== accepted?.listing ||
    s.collection !== accepted.collection ||
    s.tokenId !== accepted.tokenId
  )
    throw Error("领取状态已变化，请复核");
  const tx = {
    chainId: 56,
    to: core,
    from: wallet,
    value: 0n,
    data: encodeFunctionData({
      abi,
      functionName: "keepNFT",
      args: [s.listing],
    }),
  };
  await client.call({ ...tx, account: wallet });
  return tx;
}
