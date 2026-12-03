import { fileURLToPath } from "node:url";
import { runJson } from "./process.mjs";
import { discoverWalletRuntime, proxyEnvironment } from "./wallet-runtime.mjs";
export class Wallet {
  constructor({
    run = runJson,
    binary,
    executable = process.execPath,
    entry = fileURLToPath(new URL("./wallet-entry.mjs", import.meta.url)),
    resolve = discoverWalletRuntime,
    getNetwork = async () => ({}),
  } = {}) {
    this.run = run;
    this.binary = binary;
    this.executable = executable;
    this.entry = entry;
    this.resolve = resolve;
    this.getNetwork = getNetwork;
    this.disabled = false;
    this.loginController = null;
    this.queue = Promise.resolve();
  }
  call(args, options) {
    const signal = options?.signal;
    if (signal?.aborted) return Promise.reject(new Error("钱包操作已取消"));
    const operation = this.queue.then(async () => {
      if (signal?.aborted) throw new Error("钱包操作已取消");
      if (this.disabled)
        throw new Error(
          "Desktop 已暂停使用 Binance 钱包；其他应用的共享会话不受影响",
        );
      const runtime = this.binary
        ? { executable: this.executable, binary: this.binary }
        : await this.resolve();
      const network = await this.getNetwork();
      if (signal?.aborted || this.disabled) throw new Error("钱包操作已取消");
      options?.beforeRun?.();
      return this.run(
        runtime.executable,
        [this.entry, runtime.binary, ...args, "--json"],
        {
          ...options,
          env: proxyEnvironment(
            process.env,
            network.settings,
            network.systemProxy,
          ),
        },
      );
    });
    this.queue = operation.catch(() => {});
    if (!signal) return operation;
    return new Promise((resolve, reject) => {
      const abort = () => reject(new Error("钱包操作已取消"));
      signal.addEventListener("abort", abort, { once: true });
      operation.then(
        (value) => {
          signal.removeEventListener("abort", abort);
          resolve(value);
        },
        (error) => {
          signal.removeEventListener("abort", abort);
          reject(error);
        },
      );
    });
  }
  status(options) {
    if (this.disabled) return Promise.resolve({ status: "PAUSED" });
    return this.call(["wallet", "status"], options);
  }
  address(options) {
    return this.call(["wallet", "address"], options);
  }
  settings() {
    return this.call(["wallet", "settings"]);
  }
  balance(options) {
    return this.call(
      [
        "wallet",
        "balance",
        "--binanceChainId",
        "56",
        "--hideLowValue",
        "false",
      ],
      options,
    );
  }
  history(cursor) {
    if (
      cursor != null &&
      (typeof cursor !== "string" ||
        !cursor.length ||
        cursor.length > 4096 ||
        /[\s\x00-\x1f]/.test(cursor) ||
        cursor.startsWith("-"))
    )
      throw new Error("无效的钱包历史分页标记");
    return this.call([
      "wallet",
      "tx-history",
      "--binanceChainId",
      "56",
      ...(cursor ? ["--nextCursor", cursor] : []),
    ]);
  }
  lock() {
    return this.call(["wallet", "tx-lock", "--binanceChainId", "56"]);
  }
  async signin() {
    this.cancelLogin();
    const controller = (this.loginController = new AbortController());
    const state = await this.status({ signal: controller.signal });
    if (state.status === "CONNECTED") return { status: "ALREADY_CONNECTED" };
    if (state.status !== "UNCONNECTED")
      throw new Error(`钱包状态 ${state.status}，请稍后刷新，不会自动重新登录`);
    try {
      return await this.call(["auth", "signin"], { signal: controller.signal });
    } catch (error) {
      if (
        /ALREADY_CONNECTED|already connected/i.test(error.message) &&
        (await this.status({ signal: controller.signal })).status ===
          "CONNECTED"
      )
        return { status: "ALREADY_CONNECTED" };
      throw error;
    }
  }
  cancelLogin() {
    this.loginController?.abort();
    this.loginController = null;
  }
  verify(id) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))
      throw new Error("无效登录请求");
    if (!this.loginController || this.loginController.signal.aborted)
      throw new Error("登录等待已取消，请重新检查钱包状态");
    return this.call(["auth", "verify", "--qrCodeId", id], {
      timeoutMs: 310000,
      signal: this.loginController?.signal,
    });
  }
  signout() {
    this.cancelLogin();
    return this.call(["auth", "signout"]);
  }
  preview(tx, options) {
    return this.call(
      [
        "contract-call",
        "preview",
        "--binanceChainId",
        "56",
        "--from",
        tx.from,
        "--to",
        tx.to,
        "--value",
        tx.value,
        "--inputData",
        tx.data,
      ],
      options,
    );
  }
  execute(requestId, options) {
    return this.call(
      ["contract-call", "execute", "--requestId", requestId],
      options,
    );
  }
}
export function bscAddress(result) {
  const rows = Array.isArray(result) ? result : result?.addresses || [];
  const entry = rows.find((row) => String(row.binanceChainId) === "56");
  const address = entry?.address;
  if (!/^0x[0-9a-f]{40}$/i.test(address || ""))
    throw new Error("钱包未返回 BSC 地址");
  return address;
}

// The CLI reads its active account, not an explicit address. Check on both
// sides of the read so a switch in another app cannot relabel its results.
export async function readForBscAddress(wallet, expected, read) {
  if (!/^0x[0-9a-f]{40}$/i.test(expected || "")) throw new Error("刷新前需确认 Binance 钱包地址");
  const verify = async () => {
    if (wallet.disabled || bscAddress(await wallet.address()).toLowerCase() !== expected.toLowerCase())
      throw new Error("Binance 钱包地址已切换，请刷新资产");
  };
  await verify();
  const result = await read();
  await verify();
  return result;
}
