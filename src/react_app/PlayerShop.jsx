import React, { useState, useRef, useEffect } from "react";
import { usePrivy, useSendTransaction, useWallets } from "@privy-io/react-auth";
import { findConnectedEmbeddedWallet } from "./embeddedWallet.mjs";
import { checkStudioWallet } from "@/utils/studioToken";
import { playerQuote, sameQuote } from "@/utils/playerShop.mjs";
export default function PlayerShop({ draft: o, reply, client, verifyReview }) {
  const { authenticated } = usePrivy(),
    { wallets } = useWallets(),
    { sendTransaction } = useSendTransaction();
  const [q, setQ] = useState(null),
    [status, setStatus] = useState("请先核对订单"),
    [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [recovery, setRecovery] = useState("");
  const locked = useRef(false);
  const key = o.direct
    ? "tc-wallet:56:" +
      o.from +
      ":" +
      o.gameId +
      ":" +
      JSON.stringify([
        o.kind,
        o.contract,
        o.token,
        o.tokenId,
        o.recipient,
        o.amount,
        o.side,
        o.method,
        o.subject,
        o.quantity,
      ])
    : "tc-shop:56:" + o.from + ":" + (o.checkout || o.contract);
  const read = () => JSON.parse(localStorage.getItem(key) || "null");
  const save = (value) => localStorage.setItem(key, JSON.stringify(value));
  const verify = async (signing = false, approval = false) => {
    const wallet = findConnectedEmbeddedWallet(wallets, o.from);
    const raw = localStorage.getItem("accountInfo"),
      a = JSON.parse(raw || "null");
    if (!authenticated || !wallet || !a?.accessToken)
      throw Error("请先在 TagAI 登录游戏所用账号并核对 Privy 钱包");
    const id = await verifyReview(signing, approval);
    await checkStudioWallet(o, id, a.ethAddr, await wallet.getEthereumProvider());
    if (raw !== localStorage.getItem("accountInfo")) throw Error("登录已变化");
  };
  async function run(sign) {
    if (locked.current || completed) return;
    locked.current = true;
    setBusy(true);
    setStatus("核对中…");
    try {
      await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
        if (!lock) throw Error("其他页面正在处理此订单");
        await verify();
        let prior = read();
        if (!prior) {
          if (recovery) throw Error("没有待恢复的原订单，请勿重复支付");
          const plan = await playerQuote(client, o);
          if (!sign || !sameQuote(q, plan)) {
            setQ(plan);
            setStatus("请核对资产变化、目标地址和网络费。每笔操作均需确认。");
            return;
          }
          const simulation = await client.call({ ...plan.tx, account: o.from });
          if (
            (plan.erc20Approval || o.kind === "erc20Transfer" || o.kind === "item") &&
            simulation.data &&
            simulation.data !== "0x" &&
            BigInt(simulation.data) !== 1n
          )
            throw Error("代币合约未确认操作成功");
          const fresh = await playerQuote(client, o);
          if (!sameQuote(plan, fresh)) throw Error("报价变化，请重新核对");
          await verify(true, plan.erc20Approval === true);
          prior = {
            id: plan.id,
            approval: plan.approval,
            to: plan.tx.to,
            data: plan.tx.data,
            value: String(plan.tx.value),
          };
          save(prior);
          try {
            const { hash } = await sendTransaction(plan.tx, {
              address: o.from,
              sponsor: false,
              uiOptions: { showWalletUIs: true, description: plan.label },
            });
            prior.hash = hash;
            save(prior);
          } catch (e) {
            if (e.code === 4001 && !e.transactionHash) localStorage.removeItem(key);
            throw e;
          }
        }
        setQ(null);
        if (!prior.hash && /^0x[\da-f]{64}$/i.test(recovery)) {
          const tx = await client.getTransaction({ hash: recovery });
          if (
            tx.from.toLowerCase() !== o.from ||
            tx.to?.toLowerCase() !== prior.to ||
            tx.input !== prior.data ||
            String(tx.value) !== prior.value
          )
            throw Error("原交易与本订单不符");
          prior.hash = recovery;
          save(prior);
        }
        if (!/^0x[\da-f]{64}$/i.test(prior.hash))
          throw Error("签名结果不确定，请先从钱包记录核对交易，勿重复付款");
        if (o.kind === "item") reply({ phase: "submitted", hash: prior.hash });
        const r = await client.waitForTransactionReceipt({
          hash: prior.hash,
          confirmations: 2,
          timeout: 60000,
        });
        if (r.transactionHash.toLowerCase() !== prior.hash.toLowerCase())
          throw Error("交易已替换，请从钱包复核");
        if (r.status !== "success" && r.status !== "reverted") throw Error("交易尚未确认");
        if (r.status === "reverted" || prior.approval) {
          localStorage.removeItem(key);
          setStatus(r.status === "reverted" ? "交易已回滚" : "授权已更新，请重新核对下一步操作");
          return;
        }
        if (o.direct) {
          const sent = await client.getTransaction({ hash: prior.hash });
          if (
            sent.from.toLowerCase() !== o.from ||
            sent.to?.toLowerCase() !== prior.to.toLowerCase() ||
            sent.input !== prior.data ||
            String(sent.value) !== prior.value
          )
            throw Error("链上交易与核对内容不匹配");
        }
        setCompleted(true);
        reply({
          phase: "settled",
          hash: prior.hash,
          tokenId: prior.id,
          collection: o.contract,
        });
        setStatus(
          o.direct
            ? "已确认交易，请返回游戏。交易哈希 " + prior.hash
            : "已提交游戏复核，请返回游戏查看到账状态",
        );
      });
    } catch (e) {
      setQ(null);
      setStatus(e.shortMessage || e.message || "请稍后恢复订单");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const on = (e) => {
      if (
        e.origin === "https://play.tagclaw.com" &&
        e.source === window.opener &&
        e.data?.type === "tc-shop-verified" &&
        e.data.nonce === o.nonce &&
        e.data.hash &&
        read()?.hash === e.data.hash
      ) {
        localStorage.removeItem(key);
        setStatus("游戏已确认到账，可以关闭此页");
      }
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);
  return (
    <>
      <small>TagClaw · BNB Chain (56)</small>
      <h1>{o.direct ? "游戏钱包请求" : o.kind === "item" ? "永久道具 · " + o.sku : "Nutbox 身份 NFT"}</h1>
      <p>Privy 钱包 {o.from}</p>
      {o.contract && <p>集合 {o.contract}</p>}
      {q && (
        <section>
          <strong>{q.label}</strong>
          <p>{q.summary}</p>
          <p>交易目标 {q.tx.to}</p>
          <button disabled={busy} onClick={() => run(true)}>
            {q.label}
          </button>
        </section>
      )}
      <p role="status">{status}</p>
      {!completed && (
        <details>
          <summary>签名中断后找回原交易</summary>
          <input
            aria-label="原交易哈希"
            value={recovery}
            onChange={(e) => setRecovery(e.target.value.trim())}
          />
        </details>
      )}
      {!completed && (
        <button disabled={busy} onClick={() => run(false)}>
          核对交易 / 恢复原订单
        </button>
      )}
    </>
  );
}
