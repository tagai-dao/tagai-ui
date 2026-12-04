import { bscAddress } from "./wallet.mjs";
import { verifyTypedData } from "ethers";
export const api = "https://bsc-api.tagai.fun/tagclaw/desktop";
const hex = /^[0-9a-f]{64}$/;
// Wallet versions serialize expiry as Unix seconds, milliseconds, or ISO 8601.
// Unknown values must never unlock a signing operation.
function expiryMs(value) {
  if (
    typeof value === "number" ||
    (typeof value === "string" && /^\d+$/.test(value))
  ) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? (n < 1e12 ? n * 1000 : n) : 0;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value))
    return Date.parse(value) || 0;
  return 0;
}
function checkSigningSettings({ devMode } = {}) {
  if (devMode?.enabled !== true || !(expiryMs(devMode.expiresAt) > Date.now()))
    throw new Error(
      "Binance 钱包签名需要有效的 Developer Mode；也可以直接登录 TagAI 主账号，无需钱包",
    );
}
export async function request(
  path,
  { token, method = "GET", json, body, headers, fetcher = fetch } = {},
) {
  const res = await fetcher(api + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(json ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: json ? JSON.stringify(json) : body,
  });
  if (res.status === 204) return true;
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null)
    throw Object.assign(
      new Error(
        typeof data?.error === "string"
          ? data.error
          : "TagAI 服务不可用，请检查版本或稍后重试",
      ),
      { status: res.status },
    );
  return data;
}
export const domain = {
  name: "TagAI Desktop Login",
  version: "1",
  chainId: 56,
};
export const types = {
  DesktopIdentity: [
    "purpose:string",
    "account:string",
    "wallet:address",
    "nonce:bytes32",
    "expires:uint256",
  ].map((s) => {
    const [name, type] = s.split(":");
    return { name, type };
  }),
};
// baw may return r||s and the recovery byte in separate fields.
export function walletSignature(result) {
  const raw = String(result?.signature || "").replace(/^0x/i, "");
  if (/^[0-9a-f]{130}$/i.test(raw)) return "0x" + raw;
  const v = String(result?.signatureRecovery ?? "").replace(/^0x/i, "");
  if (/^[0-9a-f]{128}$/i.test(raw) && /^(0?0|0?1|1b|1c)$/i.test(v))
    return "0x" + raw + v.padStart(2, "0");
  throw new Error("钱包未返回有效的登录签名");
}
export class DesktopIdentity {
  constructor(wallet, changed, send = request) {
    Object.assign(this, { wallet, changed, send });
    this.revision = 0;
  }
  set grant(address) { this.grantedAddress = address; this.autonomous = false; }
  get grant() { return this.grantedAddress; }
  replace(session) {
    this.pendingLogin = null;
    this.revision++;
    this.grant = null;
    this.session = session;
    this.changed();
    return this.state();
  }
  state() {
    if (!this.session || this.session.expiresAt <= Date.now())
      return { account: null, tradingWallet: null };
    return { account: this.session.account, tradingWallet: this.grant, ...(this.autonomous && {autonomous:true}) };
  }
  async verified() {
    const s = this.session;
    if (!this.state().account) throw new Error("请先登录 TagAI 主账号");
    let a;
    try {
      a = await this.send("/me", { token: s.token });
    } catch (e) {
      if (e.status === 401 && this.session === s) this.replace(null);
      throw e;
    }
    if (this.session !== s || a.id !== s.account.id)
      throw new Error("TagAI 账号已变化，请重试");
    s.account = a;
    return s;
  }
  async walletAddress() {
    if ((await this.wallet.status()).status !== "CONNECTED")
      throw new Error("请先连接 Binance Agentic Wallet");
    return bscAddress(await this.wallet.address()).toLowerCase();
  }
  async allowTrade(expected, autonomous = false) {
    const s = await this.verified(),
      address = await this.walletAddress();
    if (s !== this.session || address !== expected || !this.state().account)
      throw new Error("账号或钱包已变化");
    this.grant = address;
    this.autonomous = autonomous;
    this.changed();
  }
  async requireTrade(address) {
    await this.verified();
    this.checkGrant(address);
  }
  checkGrant(address) {
    if (
      !this.state().account ||
      !this.grant ||
      this.grant !== address.toLowerCase()
    )
      throw new Error(
        "请在 Binance Agentic Wallet 设置中单独授权 Agent 使用当前 Binance 钱包交易",
      );
  }
  async authenticate(kind, code, expectedWallet, verifier) {
    const revision = this.revision;
    let result;
    if (kind === "code") {
      if (!hex.test(code || "")) throw new Error("请输入 TagAI 一次性授权码");
      if (!hex.test(verifier || "")) throw new Error("登录窗口校验失败");
      result = await this.send("/exchange", {
        method: "POST",
        json: { code, verifier },
      });
    } else {
      if (!["login", "link"].includes(kind)) throw new Error("无效的登录方式");
      const s = kind === "link" ? await this.verified() : null,
        wallet = await this.walletAddress();
      if (wallet !== expectedWallet)
        throw new Error("确认后钱包已切换，请重试");
      checkSigningSettings(await this.wallet.settings());
      const m = await this.send("/wallet/challenge", {
        method: "POST",
        token: s?.token,
        json: { purpose: kind, wallet },
      });
      if (
        m.wallet !== wallet ||
        m.purpose !== kind ||
        m.account !== (s?.account.id || "") ||
        !/^0x[0-9a-f]{64}$/.test(m.nonce) ||
        !Number.isSafeInteger(m.expires) ||
        m.expires * 1000 <= Date.now() ||
        m.expires * 1000 > Date.now() + 180000
      )
        throw new Error("TagAI 登录挑战无效");
      const typed = {
        domain,
        types: {
          ...types,
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
          ],
        },
        primaryType: "DesktopIdentity",
        message: m,
      };
      const message = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_signTypedData_v4",
        params: [wallet, JSON.stringify(typed)],
      });
      const preview = await this.wallet.call([
        "sign-message",
        "preview",
        "--binanceChainId",
        "56",
        "--message",
        message,
        "--signType",
        "EIP712",
      ]);
      if (!preview?.requestId || this.revision !== revision)
        throw new Error("登录签名预览已失效");
      if (
        !preview.parsedMessage ||
        preview.parsedMessage.messageType !== "SignTypedData" ||
        preview.parsedMessage.preCheckCode ||
        preview.risks?.riskDetails?.length ||
        preview.risks?.riskBehaviors?.length
      )
        throw new Error(
          "钱包未确认这是低风险登录消息，请改用 TagAI 网页授权码",
        );
      this.pendingLogin = {
        id: preview.requestId,
        run: async () => {
          checkSigningSettings(await this.wallet.settings());
          const currentWallet = await this.walletAddress();
          if (
            revision !== this.revision ||
            Date.now() >=
              Math.min(
                m.expires * 1000,
                preview.expiresAt == null
                  ? Infinity
                  : expiryMs(preview.expiresAt),
              ) ||
            currentWallet !== wallet
          )
            throw new Error("登录预览已过期或钱包已切换");
          let signed = await this.wallet.call([
            "sign-message",
            "execute",
            "--requestId",
            String(preview.requestId),
          ]);
          const order = signed.orderId;
          while (
            !signed.signature &&
            order &&
            Date.now() < m.expires * 1000 &&
            revision === this.revision &&
            !/reject|fail|cancel/i.test(signed.status || "")
          ) {
            await new Promise((r) => setTimeout(r, 1800));
            signed = await this.wallet.call([
              "sign-message",
              "result",
              "--order-id",
              String(order),
            ]);
          }
          const signature = walletSignature(signed);
          if (
            revision !== this.revision ||
            verifyTypedData(domain, types, m, signature).toLowerCase() !==
              wallet
          )
            throw new Error("未取得有效的钱包登录签名");
          result = await this.send("/wallet/verify", {
            method: "POST",
            token: s?.token,
            json: { nonce: m.nonce.slice(2), signature },
          });
          if (kind === "link") return { linked: result.linked === true };
          return this.accept(result, revision);
        },
      };
      return { previewId: preview.requestId };
    }
    return this.accept(result, revision);
  }
  confirm(id) {
    const pending = this.pendingLogin;
    this.pendingLogin = null;
    if (!pending || pending.id !== id) throw new Error("登录预览无效");
    return pending.run();
  }
  accept(result, revision) {
    if (
      revision !== this.revision ||
      !hex.test(result.token) ||
      !/^\d+$/.test(result.account?.id) ||
      !(result.expiresAt > Date.now())
    )
      throw new Error("TagAI 登录响应已失效");
    this.replace(result);
    return result;
  }
}
