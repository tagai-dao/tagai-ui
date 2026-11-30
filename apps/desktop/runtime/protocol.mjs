import { fileURLToPath } from "node:url";
import { runJson, nodeExecutable, childEnvironment } from "./process.mjs";
import { walletCheck } from "../vendor/tagclaw/scripts/lib/wallet-check.mjs";
import { Wallet } from "./wallet.mjs";
const script = fileURLToPath(
  new URL("../vendor/tagclaw/scripts/tagclaw.mjs", import.meta.url),
);
const allowed = new Set([
  "capabilities",
  "wallet-check",
  "resolve-token",
  "token-search",
  "token-info",
  "price",
  "token-balance",
  "prepare-trade",
  "wallet-payload",
  "receipt",
  "api",
  "creation-options",
  "prepare-create",
  "ipshare-info",
  "ipshare-quote",
  "prepare-ipshare",
  "mining-pools",
  "pool-info",
  "prepare-pool",
  "nft-info",
  "nft-holdings",
  "prepare-nft",
  "index-info",
  "prepare-index",
]);
export function createProtocol({
  run = runJson,
  createWallet = () => new Wallet(),
  getExecutable = nodeExecutable,
} = {}) {
  return function protocol(command, input = {}, options = {}) {
    if (!allowed.has(command)) throw new Error("未允许的协议操作");
    if (command === "wallet-check")
      return walletCheck(
        {
          ...input,
          operation: input.operation === "nft" ? "index" : input.operation,
        },
        {
          run: async (args) => ({
            success: true,
            data: await createWallet().call(
              args.filter((arg) => arg !== "--json"),
              options,
            ),
          }),
        },
      );
    return run(getExecutable(), [script, command, "--input", "-"], {
      input,
      env: childEnvironment(),
      timeoutMs: 90000,
      ...options,
    });
  };
}
export const protocol = createProtocol();
