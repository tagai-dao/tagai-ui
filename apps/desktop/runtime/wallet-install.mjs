import fs from "node:fs";
import path from "node:path";
import {
  discoverWalletRuntime,
  officialWalletBinary,
  runtimeDirectories,
  walletEnvironment,
} from "./wallet-runtime.mjs";
import { runJson } from "./process.mjs";

export const walletPackage = "@binance/agentic-wallet@1.12.1";

// Called only by an explicit UI action. No global installs, shell, or model-supplied paths.
export function walletInstaller(
  directory,
  { discover = discoverWalletRuntime, run = runJson, env = process.env } = {},
) {
  let pending;
  return () => {
    if (pending) return pending;
    pending = (async () => {
      try {
        const installed = officialWalletBinary(
          path.join(directory, "node_modules/.bin/baw"),
        );
        if (installed.version === "1.12.1")
          return { installed: true, version: installed.version };
      } catch {}
      const { executable } = await discover({ env, nodeOnly: true });
      const candidates = [
        path.join(
          path.dirname(executable),
          "../lib/node_modules/npm/bin/npm-cli.js",
        ),
        ...runtimeDirectories(env).map((dir) => path.join(dir, "npm")),
      ];
      let npm;
      for (const candidate of candidates) {
        try {
          const resolved = fs.realpathSync(candidate);
          const manifest = JSON.parse(
            fs.readFileSync(
              path.join(path.dirname(resolved), "../package.json"),
              "utf8",
            ),
          );
          if (
            manifest.name === "npm" &&
            path.basename(resolved) === "npm-cli.js"
          ) {
            npm = resolved;
            break;
          }
        } catch {}
      }
      if (!npm) throw new Error("未找到 npm，请安装带 npm 的 Node.js 后重试。");
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      await run(
        executable,
        [
          npm,
          "install",
          "--prefix",
          directory,
          "--registry=https://registry.npmjs.org",
          "--ignore-scripts",
          "--no-audit",
          "--no-fund",
          "--save-exact",
          "--json",
          walletPackage,
        ],
        {
          env: walletEnvironment(env),
          timeoutMs: 180000,
        },
      );
      const installed = officialWalletBinary(
        path.join(directory, "node_modules/.bin/baw"),
      );
      if (installed.version !== "1.12.1")
        throw new Error("钱包组件版本校验失败，请重试安装。");
      return { installed: true, version: installed.version };
    })().finally(() => {
      pending = null;
    });
    return pending;
  };
}
