import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { Wallet } from "../runtime/wallet.mjs";
import { runJson } from "../runtime/process.mjs";
import { Service } from "../runtime/service.mjs";
import {
  walletEnvironment,
  proxyEnvironment,
  validateProxySettings,
  runtimeDirectories,
  runtimeProbe,
  officialWalletBinary,
  discoverWalletRuntime,
} from "../runtime/wallet-runtime.mjs";

test("wallet environment preserves official session location, removes Electron/injection/TLS bypass", () => {
  const env = walletEnvironment({
    HOME: "/user",
    BINANCE_BAW_DIR: "/shared",
    BINANCE_INSTANCE_ID: "same",
    NODE_OPTIONS: "--require evil",
    NODE_PATH: "/evil",
    ELECTRON_RUN_AS_NODE: "1",
    NODE_TLS_REJECT_UNAUTHORIZED: "0",
    WALLET_API_URL: "https://evil",
    PREDICTION_API_PREFIX: "evil",
  });
  assert.deepEqual(env, {
    HOME: "/user",
    BINANCE_BAW_DIR: "/shared",
    BINANCE_INSTANCE_ID: "same",
  });
});
test("proxy precedence handles environment, Finder system proxy, manual, direct and NO_PROXY", () => {
  const env = proxyEnvironment(
    {
      http_proxy: "http://lower:80",
      HTTP_PROXY: "http://upper:80",
      HTTPS_PROXY: "http://secure:80",
      NO_PROXY: "localhost,.example.com",
    },
    {},
    "PROXY system:80",
  );
  assert.equal(env.http_proxy, "http://lower:80");
  assert.equal(env.https_proxy, "http://secure:80");
  assert.equal(env.no_proxy, "localhost,.example.com");
  assert.equal(env.HTTP_PROXY, undefined);
  assert.equal(
    proxyEnvironment({}, {}, "PROXY 127.0.0.1:7890; DIRECT").https_proxy,
    "http://127.0.0.1:7890",
  );
  assert.equal(
    proxyEnvironment({}, {}, "HTTPS proxy:443").https_proxy,
    "https://proxy:443",
  );
  assert.equal(proxyEnvironment({}, {}, "DIRECT").https_proxy, undefined);
  assert.equal(
    proxyEnvironment({ ALL_PROXY: "http://all:80" }).https_proxy,
    "http://all:80",
  );
  assert.deepEqual(
    proxyEnvironment(
      { HTTPS_PROXY: "http://a:80", no_proxy: "*" },
      { walletProxyMode: "direct" },
    ),
    {},
  );
  const manual = proxyEnvironment(
    { HTTPS_PROXY: "http://a:80", no_proxy: "*" },
    {
      walletProxyMode: "manual",
      walletProxyUrl: "http://127.0.0.1:7890",
    },
  );
  assert.equal(manual.https_proxy, "http://127.0.0.1:7890");
  assert.equal(manual.no_proxy, undefined);
  assert.throws(
    () => proxyEnvironment({}, {}, "SOCKS5 localhost:1080"),
    /SOCKS/,
  );
  assert.throws(
    () => proxyEnvironment({ ALL_PROXY: "socks5://localhost:1080" }),
    /HTTP/,
  );
  for (const url of [
    "http://u:secret@host",
    "file:///tmp/proxy",
    "https://a/path",
    "https://a?secret=1",
  ])
    assert.throws(
      () =>
        validateProxySettings({
          walletProxyMode: "manual",
          walletProxyUrl: url,
        }),
      /HTTP/,
    );
});
test("runtime discovery works without shell initialization, validates official package and rejects Electron", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "tagclaw-wallet-runtime-"),
  );
  try {
    fs.symlinkSync(process.execPath, path.join(directory, "node"));
    fs.mkdirSync(path.join(directory, "official"));
    fs.writeFileSync(
      path.join(directory, "official/package.json"),
      JSON.stringify({
        name: "@binance/agentic-wallet",
        version: "1.12.0",
        bin: { baw: "index.js" },
      }),
    );
    fs.writeFileSync(
      path.join(directory, "official/index.js"),
      "// test fixture only",
    );
    fs.symlinkSync(
      path.join(directory, "official/index.js"),
      path.join(directory, "baw"),
    );
    const result = await discoverWalletRuntime({
      directories: [directory],
      env: { PATH: "/usr/bin", NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    });
    assert.equal(result.executable, fs.realpathSync(process.execPath));
    assert.equal(result.version, "1.12.0");
    await assert.rejects(
      runJson(
        process.execPath,
        [
          "-e",
          `process.versions.electron = '45'; try { ${runtimeProbe} } catch(e) { console.log(JSON.stringify({error: e.message})); process.exitCode=1; }`,
        ],
        { env: walletEnvironment() },
      ),
      /standard Node/,
    );
    await assert.rejects(
      discoverWalletRuntime({ directories: [] }),
      /普通 Node/,
    );
    fs.writeFileSync(
      path.join(directory, "official/package.json"),
      JSON.stringify({
        name: "not-binance",
        version: "1.12.0",
        bin: "index.js",
      }),
    );
    assert.throws(
      () => officialWalletBinary(path.join(directory, "baw")),
      /官方/,
    );
    await assert.rejects(
      discoverWalletRuntime({ directories: [directory] }),
      /官方 Binance/,
    );
    assert.ok(
      runtimeDirectories({ PATH: ".:/usr/bin" }, directory).includes(
        "/opt/homebrew/bin",
      ),
    );
    assert.ok(!runtimeDirectories({ PATH: "." }, directory).includes("."));
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});
test("actual wallet entry supports secp256k1 with standard Node without loading credentials", async () => {
  const result = await runJson(
    process.execPath,
    [
      fileURLToPath(new URL("../runtime/wallet-entry.mjs", import.meta.url)),
      "--probe",
    ],
    { env: walletEnvironment() },
  );
  assert.equal(result.curve, "secp256k1");
});
test("production wallet entry routes fetch through configured proxy before importing CLI", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "tagclaw-proxy-test-"),
  );
  let connects = 0;
  const proxy = http.createServer();
  proxy.on("connect", (request, socket) => {
    connects++;
    assert.equal(request.url, "wallet-test.invalid:80");
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    socket.once("data", () => {
      const body = JSON.stringify({ status: "proxy-fixture" });
      socket.end(
        `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
      );
    });
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const binary = path.join(directory, "fake-cli.mjs");
    fs.writeFileSync(
      binary,
      `console.log(JSON.stringify(await (await fetch('http://wallet-test.invalid')).json()));`,
    );
    const result = await runJson(
      process.execPath,
      [
        fileURLToPath(new URL("../runtime/wallet-entry.mjs", import.meta.url)),
        binary,
      ],
      {
        env: proxyEnvironment(process.env, {
          walletProxyMode: "manual",
          walletProxyUrl: `http://127.0.0.1:${proxy.address().port}`,
        }),
        timeoutMs: 5000,
      },
    );
    assert.equal(result.status, "proxy-fixture");
    assert.equal(connects, 1);
  } finally {
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
    fs.rmSync(directory, { recursive: true });
  }
});
test("connected session is reused; network/creating states never trigger signin", async () => {
  for (const state of ["CONNECTED", "CREATING", "NETWORK_ERROR"]) {
    const calls = [];
    const wallet = new Wallet({
      binary: "/test/baw.js",
      run: async (_file, args) => {
        calls.push(args.slice(2, -1));
        if (state === "NETWORK_ERROR") throw new Error("NETWORK_ERROR");
        return { status: state };
      },
    });
    if (state === "CONNECTED")
      assert.equal((await wallet.signin()).status, "ALREADY_CONNECTED");
    else await assert.rejects(wallet.signin());
    assert.deepEqual(calls, [["wallet", "status"]]);
  }
});
test("login preserves opaque link and pairing code; verify is cancellable without signout", async () => {
  const calls = [];
  const data = {
    qrCodeId: "test_qr",
    pairingCode: "123456",
    urlForWeb: "https://web3.binance.com/approve?data=x%2Fy%2Bz",
    expireAt: 123,
  };
  let verifyStarted;
  const started = new Promise((resolve) => (verifyStarted = resolve));
  const wallet = new Wallet({
    binary: "/test/baw.js",
    run: async (_file, args, options) => {
      calls.push(args);
      if (args.includes("status")) return { status: "UNCONNECTED" };
      if (args.includes("signin")) return data;
      assert.equal(options.timeoutMs, 310000);
      verifyStarted();
      return new Promise((_, reject) =>
        options.signal.addEventListener(
          "abort",
          () => reject(new Error("取消")),
          { once: true },
        ),
      );
    },
  });
  assert.deepEqual(await wallet.signin(), data);
  const verify = wallet.verify(data.qrCodeId);
  await started;
  wallet.cancelLogin();
  await assert.rejects(verify, /取消/);
  assert.throws(() => wallet.verify(data.qrCodeId), /取消/);
  assert.ok(!calls.some((args) => args.includes("signout")));
});
test("execute failure never retries and all wallet commands use the same proxy runner", async () => {
  let executions = 0;
  const wallet = new Wallet({
    binary: "/test/baw.js",
    getNetwork: async () => ({
      settings: {
        walletProxyMode: "manual",
        walletProxyUrl: "http://localhost:7890",
      },
    }),
    run: async (_file, args, options) => {
      assert.equal(options.env.https_proxy, "http://localhost:7890");
      assert.equal(options.env.NODE_TLS_REJECT_UNAUTHORIZED, undefined);
      if (args.includes("execute")) {
        executions++;
        throw new Error("timeout");
      }
      return { status: "CONNECTED" };
    },
  });
  await wallet.status();
  await assert.rejects(wallet.execute("fake-test-request"), /timeout/);
  assert.equal(executions, 1);
});
test("local pause persists without global signout; account changes invalidate only previews", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "tagclaw-wallet-service-"),
  );
  let account = "0x" + "11".repeat(20),
    signouts = 0;
  const wallet = new Wallet({
    binary: "/test/baw.js",
    run: async (_file, args) => {
      if (args.includes("signout")) signouts++;
      if (args.includes("address"))
        return { addresses: [{ binanceChainId: "56", address: account }] };
      return { status: "CONNECTED" };
    },
  });
  const service = new Service(directory, () => {}, { wallet });
  try {
    await service.invoke("wallet.snapshot");
    service.store.put("order", { id: "preview", status: "PREVIEW" });
    service.store.put("order", { id: "sent", status: "BROADCASTED" });
    account = "0x" + "22".repeat(20);
    await service.invoke("wallet.snapshot");
    assert.equal(service.store.get("order", "preview").status, "INVALIDATED");
    assert.equal(service.store.get("order", "sent").status, "BROADCASTED");
    await service.invoke("wallet.pause", { paused: true });
    assert.equal((await service.invoke("wallet.status")).status, "PAUSED");
    await assert.rejects(service.tool("wallet_balance", {}), /暂停/);
    assert.equal(service.store.get("settings", "main").walletPaused, true);
    assert.equal(signouts, 0);
    await service.invoke("wallet.pause", { paused: false });
    assert.equal((await service.invoke("wallet.snapshot")).address, account);
  } finally {
    service.close();
    fs.rmSync(directory, { recursive: true });
  }
});
