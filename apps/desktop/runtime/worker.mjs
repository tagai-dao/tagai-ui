import { Service } from "./service.mjs";
import { configureExecutable } from "./process.mjs";
import { Wallet } from "./wallet.mjs";
import { randomUUID } from "node:crypto";
let service;
const networkRequests = new Map();
const post = (value) => process.parentPort.postMessage(value);
import { localCodex } from "./local-codex.mjs";
import { proxyEnvironment, discoverWalletRuntime } from "./wallet-runtime.mjs";
import { walletInstaller } from "./wallet-install.mjs";
import path from "node:path";
let installWallet;
function systemProxy(target = "wallet") {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      networkRequests.delete(id);
      reject(new Error("读取系统代理超时，请检查网络或配置手动代理"));
    }, 10000);
    networkRequests.set(id, (message) => {
      clearTimeout(timer);
      message.error
        ? reject(new Error("无法读取系统代理，请配置手动代理"))
        : resolve(message.proxy);
    });
    post({ networkRequest: id, target });
  });
}
process.parentPort.on("message", async (event) => {
  const message = event.data;
  try {
    if (message.type === "network") {
      networkRequests.get(message.id)?.(message);
      networkRequests.delete(message.id);
      return;
    }
    if (message.type === "init") {
      configureExecutable(message.executable);
      const managedDirectory = path.join(message.directory, "wallet-component");
      installWallet = walletInstaller(managedDirectory);
      const wallet = new Wallet({
        resolve: () => discoverWalletRuntime({ managedDirectory }),
        entry: message.walletEntry,
        getNetwork: async (target = "wallet") => {
          const settings = service.store.get("settings", "main") || {};
          const hasEnvProxy = [
            "http_proxy",
            "https_proxy",
            "all_proxy",
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
          ].some((key) => process.env[key]);
          return {
            settings,
            systemProxy:
              (!settings.walletProxyMode ||
                settings.walletProxyMode === "auto") &&
              !hasEnvProxy
                ? await systemProxy(target)
                : "DIRECT",
          };
        },
      });
      service = new Service(message.directory, (event) => post({ event }), {
        wallet,
        codexEnabled: message.codexEnabled === true,
        codex: async (options) => {
          const hasProxy = [
            "HTTPS_PROXY",
            "HTTP_PROXY",
            "ALL_PROXY",
            "https_proxy",
            "http_proxy",
            "all_proxy",
          ].some((k) => process.env[k]);
          return localCodex({
            ...options,
            network: proxyEnvironment(
              process.env,
              {},
              hasProxy ? "DIRECT" : await systemProxy("codex"),
            ),
          });
        },
      });
      service.key = message.key || "";
      service.identity.session = message.desktopSession || null;
      post({ ready: true });
      return;
    }
    if (message.type === "key") {
      service.key = message.key;
      post({ id: message.id, result: true });
      return;
    }
    const result =
      message.method === "wallet.install"
        ? await installWallet()
        : await service.invoke(message.method, message.params);
    post({ id: message.id, result });
  } catch (error) {
    post({
      id: message.id,
      error: error.message,
      fatal: message.type === "init",
    });
  }
});
