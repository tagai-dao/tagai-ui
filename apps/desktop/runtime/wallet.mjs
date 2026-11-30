import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { runJson, nodeExecutable, childEnvironment } from "./process.mjs";

const require = createRequire(import.meta.url);
export function walletBinary() {
  // Resolve the bundled package, never execute a user/model-selected binary.
  let directory = path.dirname(require.resolve("@binance/agentic-wallet"));
  while (!fs.existsSync(path.join(directory, "package.json")))
    directory = path.dirname(directory);
  const pkg = JSON.parse(
    fs.readFileSync(path.join(directory, "package.json"), "utf8"),
  );
  return path.resolve(
    directory,
    typeof pkg.bin === "string" ? pkg.bin : pkg.bin.baw,
  );
}
export class Wallet {
  constructor({ run = runJson, binary, executable = nodeExecutable() } = {}) {
    this.run = run;
    this.binary = binary;
    this.executable = executable;
    this.queue = Promise.resolve();
  }
  call(args, options) {
    const signal = options?.signal;
    if (signal?.aborted) return Promise.reject(new Error("钱包操作已取消"));
    const operation = this.queue.then(() => {
      if (signal?.aborted) throw new Error("钱包操作已取消");
      return this.run(
        this.executable,
        [
          fileURLToPath(new URL("./wallet-entry.mjs", import.meta.url)),
          this.binary || walletBinary(),
          ...args,
          "--json",
        ],
        { env: childEnvironment(), ...options },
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
  history() {
    return this.call(["wallet", "tx-history", "--binanceChainId", "56"]);
  }
  lock() {
    return this.call(["wallet", "tx-lock", "--binanceChainId", "56"]);
  }
  signin() {
    return this.call(["auth", "signin"]);
  }
  verify(id) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))
      throw new Error("无效登录请求");
    return this.call(["auth", "verify", "--qrCodeId", id], {
      timeoutMs: 310000,
    });
  }
  signout() {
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
  execute(requestId) {
    return this.call(["contract-call", "execute", "--requestId", requestId]);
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
