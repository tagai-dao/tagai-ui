import PlayerShop from "./PlayerShop.jsx";
import { validateOrder } from "@/utils/playerShop.mjs";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  PrivyProvider,
  usePrivy,
  useSendTransaction,
  useWallets,
} from "@privy-io/react-auth";
import { createPublicClient, fallback, http } from "viem";
import { customBsc } from "@/utils/privy";
import { PrivyConfig } from "@/config";
import { checkStudioWallet } from "@/utils/studioToken";
import { studioCheckoutIdentity } from "@/utils/studioCheckoutIdentity";
import { formatEther } from "viem";
import { findConnectedEmbeddedWallet } from "./embeddedWallet.mjs";
import {
  orderKey,
  quote,
  drawState,
  prepareDraw,
  prepareClaim,
} from "@/utils/studioDraw.mjs";
import { core } from "@/utils/begbetQuote.mjs";
import "./studio-token.css";
const client = createPublicClient({
  chain: customBsc,
  transport: fallback(customBsc.rpcUrls.default.http.map((url) => http(url))),
});
const phases = {
  pending: "等待随机数与分配，请稍后复核",
  claim: "已揭晓，保留 NFT 需要单独签名并支付网络费",
  owned: "已核对钱包持有",
  refund: "抽取已结束，请在 Begbet 核对退款",
  reverted: "抽取交易已回滚",
  check: "当前钱包未持有，请到 Begbet 核对结算",
};
function Draw({ draft, reply }) {
  const { from, contract } = draft;
  const key = orderKey(from);
  const { ready, authenticated } = usePrivy();
  const { wallets, ready: walletReady } = useWallets();
  const { sendTransaction } = useSendTransaction();
  const wallet = findConnectedEmbeddedWallet(wallets, from);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [q, setQuote] = useState(),
    [state, setState] = useState(),
    [order, setOrder] = useState(),
    [hash, setHash] = useState("");
  const lock = useRef(false);
  const read = () => JSON.parse(localStorage.getItem(key) || "null");
  const save = (o) => {
    setOrder(o);
    localStorage.setItem(key, JSON.stringify(o));
  };
  async function act(action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (!authenticated || !wallet)
        throw Error("请先在 TagAI 登录游戏所用的账号并确认 Privy 钱包。");
      const saved = localStorage.getItem("accountInfo");
      const a = JSON.parse(saved || "null");
      const verify = async () => {
        if (!a?.accessToken || saved !== localStorage.getItem("accountInfo"))
          throw Error("请重新核对账号");
        const id = await studioCheckoutIdentity(a.twitterId, a.accessToken);
        await checkStudioWallet(
          draft,
          id,
          a.ethAddr,
          await wallet.getEthereumProvider(),
        );
        if (saved !== localStorage.getItem("accountInfo"))
          throw Error("账号已变化");
      };
      await verify();
      await navigator.locks.request(
        key,
        { ifAvailable: true },
        async (held) => {
          if (!held) throw Error("其他页面正在处理这笔订单");
          let o = read();
          setOrder(o);
          if (action === "new") {
            if (
              !o ||
              o.draw !== order?.draw ||
              !["owned", "refund", "reverted"].includes(state?.phase)
            )
              throw Error("请先复核原订单");
            localStorage.removeItem(key);
            o = null;
            setOrder(null);
            setState(null);
          }
          if (o?.uncertain) {
            if (action !== "restore" || !/^0x[a-f0-9]{64}$/i.test(hash))
              throw Error(
                "签名结果未知，请核对 Privy 原交易哈希，勿重复支付。",
              );
            const recovered = { ...o, [o.uncertain]: hash, uncertain: null };
            if (o.uncertain === "draw") await drawState(client, from, hash);
            else {
              const expected = await client.getTransaction({ hash });
              if (
                expected.from.toLowerCase() !== from ||
                expected.to?.toLowerCase() !== core.toLowerCase() ||
                expected.input !== o.expected
              )
                throw Error("领取交易不匹配");
            }
            o = recovered;
            save(o);
          }
          if (action === "pay" || action === "keep") {
            const paying = action === "pay";
            if (paying ? !!o : !o?.draw || o.draw !== order?.draw || o.keep)
              throw Error("订单已变化，请刷新");
            const tx = paying
              ? await prepareDraw(client, from, contract, q)
              : await prepareClaim(client, from, o.draw, state);
            await verify();
            const step = paying ? "draw" : "keep";
            const prior = o;
            const reserved = {
              ...o,
              contract: o?.contract || contract,
              uncertain: step,
              expected: tx.data,
            };
            save(reserved);
            try {
              const { hash: sent } = await sendTransaction(tx, {
                address: from,
                sponsor: false,
                uiOptions: {
                  showWalletUIs: true,
                  description: paying ? "Begbet 共享池抽取" : "保留已揭晓 NFT",
                },
              });
              o = { ...reserved, uncertain: null, [step]: sent };
              save(o);
            } catch (e) {
              if (e?.code === 4001 && !e?.transactionHash) save(prior);
              throw e;
            }
          }
          if (!o) {
            setState(null);
            setQuote(await quote(client, from, contract));
            return;
          }
          setQuote(null);
          if (o.keep) {
            const receipt = await client.getTransactionReceipt({
              hash: o.keep,
            });
            if (receipt.status === "reverted") {
              o = { ...o, keep: null };
              save(o);
            }
          }
          const result = await drawState(client, from, o.draw);
          setState(result);
          if (o.contract === contract)
            reply?.({
              phase: result.phase,
              collection: result.collection,
              tokenId: result.tokenId,
              hash: o.keep || o.draw,
            });
        },
      );
    } catch (e) {
      setQuote(null);
      setMessage(e.shortMessage || e.message || "请稍后复核");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    setQuote(null);
    setState(null);
    if (ready && walletReady) void act("refresh");
  }, [ready, walletReady, wallet, authenticated]);
  return (
    <>
      <small>TagClaw Studio · BSC</small>
      <h1>Begbet 共享池</h1>
      <p>游戏支持的集合 {contract}</p>
      <p>
        共享池可能抽到其他集合。只有实际到账且符合当前游戏映射的 NFT
        才能获得对应权益。
      </p>
      <p>
        钱包 {from}
        <br />
        合约 {core}
      </p>
      {q && !order && (
        <section>
          <p>
            抽取费 {formatEther(q.price[0])} BNB · 随机数费用{" "}
            {formatEther(q.price[1])} BNB
          </p>
          <strong>合计 {formatEther(q.price[2])} BNB，另付网络费</strong>
          <br />
          <button disabled={busy} onClick={() => act("pay")}>
            使用 Privy 确认抽取
          </button>
        </section>
      )}
      {order && (
        <section>
          <p>原订单集合 {order.contract}</p>
          <p>抽取交易 {order.draw}</p>
          {order.keep && <p>保留交易 {order.keep}</p>}
          {order.uncertain && (
            <>
              <input
                placeholder="原交易哈希"
                value={hash}
                onChange={(e) => setHash(e.target.value)}
              />
              <button disabled={busy} onClick={() => act("restore")}>
                恢复原交易
              </button>
            </>
          )}
          {state && (
            <>
              <h2>{phases[state.phase]}</h2>
              {state.collection && (
                <p>
                  {state.collection === contract ? "匹配游戏集合" : "其他集合"}{" "}
                  · {state.collection} #{state.tokenId} · 区块{" "}
                  {String(state.block)}
                </p>
              )}
              {state.phase === "claim" && !order.keep && !order.uncertain && (
                <button disabled={busy} onClick={() => act("keep")}>
                  确认保留 NFT
                </button>
              )}
              {["owned", "reverted", "refund"].includes(state.phase) && (
                <button disabled={busy} onClick={() => act("new")}>
                  结束订单并查看新报价
                </button>
              )}
            </>
          )}
        </section>
      )}
      <p role="status">{busy ? "正在核对…" : message}</p>
      <button disabled={busy} onClick={() => act("refresh")}>
        {order ? "复核到账" : "刷新报价"}
      </button>
      <p>
        <a href="https://begbet.fun" target="_blank" rel="noreferrer">
          查看 Begbet 结算记录
        </a>
      </p>
    </>
  );
}
export function mount(encoded, order, reply) {
  const target = document.getElementById("review");
  let draft;
  try {
    if (order) draft = validateOrder(order);
    else
      draft = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
    if (
      !order &&
      (!/^[1-9]\d{0,19}$/.test(draft.accountId) ||
        ![draft.contract, draft.from].every(
          (v) =>
            typeof v === "string" &&
            /^0x[a-f0-9]{40}$/.test(v) &&
            !/^0x0{40}$/.test(v),
        ))
    )
      throw Error();
  } catch {
    target.textContent = "请从游戏商店重新打开共享池。";
    return;
  }
  createRoot(target).render(
    <PrivyProvider
      appId={PrivyConfig.appId}
      clientId={PrivyConfig.clientId}
      config={{
        embeddedWallets: {
          showWalletUIs: true,
          ethereum: { createOnLogin: "off" },
        },
        defaultChain: customBsc,
        supportedChains: [customBsc],
      }}
    >
      {order && order.kind !== "draw" ? (
        <PlayerShop draft={draft} reply={reply} client={client} />
      ) : (
        <Draw draft={draft} reply={reply} />
      )}
    </PrivyProvider>,
  );
}
