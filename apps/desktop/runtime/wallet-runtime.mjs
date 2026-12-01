import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runJson } from "./process.mjs";

// The official CLI owns ~/.baw and Keychain. Never copy or decrypt its session.
export function walletEnvironment(source = process.env) {
  const env = { ...source };
  for (const key of [
    "ELECTRON_RUN_AS_NODE",
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_TLS_REJECT_UNAUTHORIZED",
    "WALLET_API_URL",
    "PREDICTION_API_PREFIX",
  ])
    delete env[key];
  return env;
}

export function validateProxySettings(settings = {}) {
  const mode = settings.walletProxyMode || "auto";
  if (!["auto", "manual", "direct"].includes(mode))
    throw new Error("无效钱包代理模式");
  let url = "";
  if (mode === "manual") {
    try {
      const parsed = new URL(settings.walletProxyUrl);
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash ||
        parsed.pathname !== "/"
      )
        throw new Error();
      url = parsed.origin;
    } catch {
      throw new Error("请输入 HTTP(S) 代理地址，不要包含密码、路径或查询参数");
    }
  }
  return { walletProxyMode: mode, walletProxyUrl: url };
}

export function proxyEnvironment(
  source,
  settings = {},
  systemProxy = "DIRECT",
) {
  const env = walletEnvironment(source);
  const { walletProxyMode: mode, walletProxyUrl: manual } =
    validateProxySettings(settings);
  const envHttp = env.http_proxy || env.HTTP_PROXY;
  const envHttps = env.https_proxy || env.HTTPS_PROXY;
  const envAll = env.all_proxy || env.ALL_PROXY;
  const noProxy = env.no_proxy ?? env.NO_PROXY ?? "";
  for (const key of [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
  ])
    delete env[key];
  if (mode === "direct") return env;
  let http = manual,
    https = manual;
  if (mode === "auto") {
    http = envHttp || envAll || "";
    https = envHttps || envHttp || envAll || "";
    if (!http && !https) {
      const rule = systemProxy.split(";")[0].trim();
      if (rule !== "DIRECT") {
        const match = /^(PROXY|HTTPS) (\S+)$/.exec(rule);
        if (!match)
          throw new Error(
            "系统代理不可用或仅支持 SOCKS；请在设置中配置 HTTP(S) 钱包代理",
          );
        http =
          https = `${match[1] === "HTTPS" ? "https" : "http"}://${match[2]}`;
      }
    }
  }
  for (const value of [http, https]) {
    if (!value) continue;
    try {
      if (!["http:", "https:"].includes(new URL(value).protocol))
        throw new Error();
    } catch {
      throw new Error("钱包代理无效：仅支持 HTTP(S) 代理，请检查代理设置");
    }
  }
  if (http) env.http_proxy = http;
  if (https) env.https_proxy = https;
  if (mode === "auto") env.no_proxy = noProxy;
  return env;
}

export const runtimeProbe = `
  const crypto = require('node:crypto');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (process.versions.electron || major < 22 || (major === 22 && minor < 13))
    throw new Error('Requires standard Node >=22.13');
  const key = crypto.createECDH('secp256k1'); key.generateKeys();
  console.log(JSON.stringify({node: process.versions.node, curve: 'secp256k1'}));
`;

export function runtimeDirectories(env = process.env, home = os.homedir()) {
  let nvm = [];
  try {
    nvm = fs
      .readdirSync(path.join(home, ".nvm/versions/node"))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((v) => path.join(home, ".nvm/versions/node", v, "bin"));
  } catch {}
  return [
    ...new Set(
      [
        ...(env.PATH || "").split(path.delimiter),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        path.join(home, ".local/bin"),
        path.join(home, ".volta/bin"),
        ...nvm,
      ].filter((p) => path.isAbsolute(p)),
    ),
  ];
}

export function officialWalletBinary(candidate) {
  const binary = fs.realpathSync(candidate);
  let directory = path.dirname(binary);
  while (directory !== path.dirname(directory)) {
    const manifest = path.join(directory, "package.json");
    if (fs.existsSync(manifest)) {
      const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
      const [major, minor] = String(pkg.version).split(".").map(Number);
      const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.baw;
      if (
        pkg.name !== "@binance/agentic-wallet" ||
        major !== 1 ||
        !Number.isInteger(minor) ||
        minor < 12 ||
        !bin ||
        fs.realpathSync(path.resolve(directory, bin)) !== binary
      )
        throw new Error(
          "需要官方 @binance/agentic-wallet 1.12.x 或兼容的 1.x 版本",
        );
      return { binary, version: pkg.version };
    }
    directory = path.dirname(directory);
  }
  throw new Error("无法确认官方 Binance CLI 安装");
}

export async function discoverWalletRuntime({
  env = process.env,
  directories = runtimeDirectories(env),
  run = runJson,
  managedDirectory,
  nodeOnly = false,
} = {}) {
  let executable, wallet;
  if (managedDirectory)
    try {
      wallet = officialWalletBinary(
        path.join(managedDirectory, "node_modules/.bin/baw"),
      );
    } catch {}
  for (const directory of directories) {
    if (!wallet)
      try {
        wallet = officialWalletBinary(path.join(directory, "baw"));
      } catch {}
    if (!executable)
      try {
        const node = fs.realpathSync(path.join(directory, "node"));
        fs.accessSync(node, fs.constants.X_OK);
        await run(node, ["-e", runtimeProbe], {
          env: walletEnvironment(env),
          timeoutMs: 5000,
        });
        executable = node;
      } catch {}
    if (executable && (wallet || nodeOnly)) return { executable, ...wallet };
  }
  throw new Error(
    !executable
      ? "未找到支持 secp256k1 的普通 Node.js（需 >=22.13）。请安装 Node.js 后重启 TagClaw；不会使用 Electron 执行钱包。"
      : "未找到官方 Binance Agentic Wallet CLI（需 >=1.12、<2）。请点击“安装官方钱包组件并登录”，无需终端安装或重启。",
  );
}
