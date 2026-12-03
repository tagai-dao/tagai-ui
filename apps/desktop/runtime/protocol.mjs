import { fileURLToPath } from "node:url";
import { runJson, nodeExecutable } from "./process.mjs";
import { walletCheck } from "../vendor/tagclaw/scripts/lib/wallet-check.mjs";
import { Wallet } from "./wallet.mjs";
import { proxyEnvironment } from "./wallet-runtime.mjs";
const script = fileURLToPath(new URL("./protocol-entry.mjs", import.meta.url));
const allowed = new Set([
  "capabilities",
  "wallet-check",
  "resolve-token",
  "token-search",
  "token-info",
  "price",
  "token-balance",
  "account-core-balances",
  "prepare-trade",
  "wallet-payload",
  "receipt",
  "transaction-details",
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
  getNetwork = async () => ({}),
} = {}) {
  return async function protocol(command, input = {}, options = {}) {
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
    const network = await getNetwork();
    options.signal?.throwIfAborted();
    return run(getExecutable(), [script, command, "--input", "-"], {
      input,
      env: {
        ...proxyEnvironment(process.env, network.settings, network.systemProxy),
        ELECTRON_RUN_AS_NODE: "1",
      },
      timeoutMs: 90000,
      ...options,
    });
  };
}
export const protocol = createProtocol();
