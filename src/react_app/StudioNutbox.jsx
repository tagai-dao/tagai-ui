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
import { notifyStudio } from "@/utils/studioTokenReturn";
import { simulate, titles } from "@/utils/nutbox-protocol.mjs";
import { parseReview, signReview } from "@/utils/nutbox-review.mjs";
import { findConnectedEmbeddedWallet } from "./embeddedWallet.mjs";
import "./studio-token.css";

// This entry deliberately never mounts AuthLoading, Layout or wallet binding logic.
function Review({ draft, encoded }) {
  const { sendTransaction } = useSendTransaction();
  const lock = useRef(false);
  const [progress, setProgress] = useState("");

  const [tx, setTx] = useState("");
  const [approved, setApproved] = useState(false);
  const { ready, authenticated } = usePrivy();
  const { wallets, ready: walletReady } = useWallets();
  const wallet = findConnectedEmbeddedWallet(wallets, draft.from);
  const [status, setStatus] = useState({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true,
      provider;
    const invalidate = () => {
      active = false;
      setStatus({ error: "账号、网络或有效期已变化，请重新核对。" });
    };
    const storage = (event) => {
      if (!event.key || event.key === "accountInfo") invalidate();
    };
    const timeout = setTimeout(() => {
      if (active) {
        active = false;
        setStatus({ error: "核对超时，请确认 TagAI 登录状态和网络后重试。" });
      }
    }, 60000);
    const timer = setTimeout(
      invalidate,
      Math.max(0, draft.expires - Date.now()),
    );
    window.addEventListener("storage", storage);
    setApproved(false);
    setStatus({});
    async function verify() {
      if (!ready || !walletReady) return;
      const saved = localStorage.getItem("accountInfo");
      const account = JSON.parse(saved || "null");
      if (
        !authenticated ||
        !wallet ||
        !account?.accessToken ||
        account.ethAddr?.toLowerCase() !== draft.from
      )
        throw Error(
          "请先在 TagAI 登录 Studio 使用的账号，确认已绑定同一 Privy 钱包，再重试。",
        );
      const id = await studioCheckoutIdentity(
        account.twitterId,
        account.accessToken,
      );
      if (!active) return;
      const current = await wallet.getEthereumProvider();
      if (!active) return;
      provider = current;
      provider.on?.("chainChanged", invalidate);
      provider.on?.("accountsChanged", invalidate);
      await checkStudioWallet(draft, id, account.ethAddr, provider);
      if (!active) return;
      const client = createPublicClient({
        chain: customBsc,
        transport: fallback(
          customBsc.rpcUrls.default.http.map((url) => http(url)),
        ),
      });
      const result = await simulate(draft, client).catch(() => {
        throw Error(
          "链上模拟未通过，请核对社区管理员、奖励比例、余额和网络后重试。",
        );
      });
      await checkStudioWallet(draft, id, account.ethAddr, provider);
      if (saved !== localStorage.getItem("accountInfo"))
        throw Error("账号已切换，请重新核对。");
      const authorize = async () => {
        if (!active || localStorage.getItem("accountInfo") !== saved)
          throw Error();
        const currentId = await studioCheckoutIdentity(
          account.twitterId,
          account.accessToken,
        );
        await checkStudioWallet(draft, currentId, account.ethAddr, provider);
        if (!active || localStorage.getItem("accountInfo") !== saved)
          throw Error();
      };
      if (active) setStatus({ result, client, authorize, saved });
    }
    verify()
      .catch((error) => {
        if (active) setStatus({ error: error.message });
      })
      .finally(() => {
        if (ready && walletReady) clearTimeout(timeout);
      });
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(timeout);
      window.removeEventListener("storage", storage);
      provider?.removeListener?.("chainChanged", invalidate);
      provider?.removeListener?.("accountsChanged", invalidate);
    };
  }, [ready, authenticated, walletReady, wallet, draft, retry]);

  const label = titles[draft.operation] || "调整比例";
  async function sign() {
    if (lock.current || !status.result || !approved) return;
    lock.current = true;
    setProgress("请在 Privy 中核对本次交易。");
    let sent = false;
    try {
      await signReview({
        draft,
        client: status.client,
        authorize: status.authorize,
        notify: (action, hash) =>
          notifyStudio(
            draft.bridge.port,
            encoded,
            action,
            draft.community,
            hash,
          ),
        send: sendTransaction,
        record: (hash) => {
          sent = true;
          setTx(hash);
          setProgress("已提交，等待链上确认与 Studio 复核。");
          try {
            sessionStorage.setItem("nutbox:submitted", hash);
          } catch {}
        },
      });
      setProgress("核验结果已返回，请在 Studio 查看矿池和分享入口。");
    } catch {
      setProgress(
        sent
          ? "请在 Studio 使用下方哈希复核，勿重复签名。"
          : "未完成确认。请先检查钱包记录和 Studio 状态，确认浏览器允许连接本机，再返回项目复核。",
      );
    }
  }
  return (
    <>
      <small>TagClaw Studio · BNB Smart Chain</small>
      <h1>Nutbox · {label}</h1>
      {draft.operation === "identity" && (
        <section>
          <h2>
            {draft.identity.name} · {draft.identity.symbol}
          </h2>
          <p>
            上限 {draft.identity.maxSupply} 枚 · 每枚兑换 {draft.identity.ratio}{" "}
            游戏代币 · 公开铸造价格 {draft.identity.nativePrice} BNB
          </p>
          <p>
            使用协议默认渲染器和指数资产，资金进入回购池。普通兑换手续费
            1%，指定 NFT 兑换
            3%。不启用推荐奖励、重抽或额外挖矿激活费用。新池奖励占比 0%。
          </p>
          <p>发行来源 {draft.identity.pump}</p>
        </section>
      )}
      <dl>
        <dt>TagAI 账号</dt>
        <dd>{draft.accountId}</dd>
        <dt>管理员</dt>
        <dd>{draft.from}</dd>
        <dt>社区</dt>
        <dd>{draft.community}</dd>
        <dt>代币</dt>
        <dd>{draft.token}</dd>
      </dl>
      <section>
        <h2>矿池奖励分配</h2>
        {draft.ratios.map((value, i) => {
          const p = draft.pools[i];
          return (
            <p key={i}>
              {p
                ? (titles[p.kind] || "其他矿池") + " · " + p.pool
                : "新建 " + label}
              <br />
              {(p?.ratio || 0) / 100}% → {value / 100}%
            </p>
          );
        })}
      </section>
      {status.error ? (
        <>
          <p role="alert">{status.error}</p>
          <button
            disabled={lock.current}
            onClick={() => setRetry((n) => n + 1)}
          >
            重新核对
          </button>
        </>
      ) : status.result ? (
        <>
          <p>
            模拟区块 {status.result.block} · 协议费用{" "}
            {String(status.result.tx.value)} wei · 预计 Gas{" "}
            {status.result.gasBNB} BNB
          </p>
          <label>
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            已核对全部矿池变化和费用
          </label>
          <button disabled={!approved || lock.current} onClick={sign}>
            使用 Privy 确认
          </button>
        </>
      ) : (
        <p>正在核对账号和链上配置…</p>
      )}
      <p role="status">{progress}</p>
      {tx && <p>交易哈希 {tx}</p>}
    </>
  );
}
export function mount(encoded) {
  const target = document.getElementById("review");
  if (!encoded) {
    const hash = sessionStorage.getItem("nutbox:submitted");
    if (/^0x[0-9a-f]{64}$/i.test(hash)) {
      target.textContent =
        "此标签页的矿池配置交易已提交。请返回原项目核验，不要重复矿池配置。交易哈希 " +
        hash;
      return;
    }
  } else {
    try {
      sessionStorage.removeItem("nutbox:submitted");
    } catch {}
  }
  let draft;
  try {
    draft = parseReview(encoded);
  } catch {
    target.textContent = "草稿无效或已过期。请在 Studio 检查参数后重新打开。";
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
      <Review draft={draft} encoded={encoded} />
    </PrivyProvider>,
  );
}
