import test from "node:test";
import assert from "node:assert/strict";
import { runJson } from "../runtime/process.mjs";
import { createProtocol } from "../runtime/protocol.mjs";
import { walletCheck } from "../vendor/tagclaw/scripts/lib/wallet-check.mjs";
import { tradeUnits } from "../vendor/tagclaw/scripts/lib/trade-units.mjs";
import { Orders } from "../runtime/orders.mjs";
import { Store } from "../runtime/store.mjs";
import { createServer } from "node:http";
import { connect } from "node:net";

test("blocked readiness states give actionable reasons without exposing a full wallet report or calling preview", async () => {
  const store = new Store(":memory:");
  const token = "0x" + "11".repeat(20);
  try {
    const orders = new Orders(
      store,
      {
        status: async () => ({ status: "CONNECTED" }),
        address: async () => [{ binanceChainId: 56, address: token }],
        preview: () => assert.fail(),
      },
      async (command) => {
        assert.equal(command, "wallet-check");
        return {
          canPreview: false,
          status: "READY_FOR_PREVIEW",
          checks: { privateDiagnostic: "sensitive test value" },
          issues: [{ code: "WALLET_LOCKED_OR_UNKNOWN" }],
        };
      },
    );
    await assert.rejects(
      orders.preview({
        operation: "trade",
        input: { token, side: "sell", amount: "1" },
      }),
      (e) =>
        e.message.includes("请先查看交易记录") &&
        e.message.includes("WALLET_LOCKED_OR_UNKNOWN") &&
        !e.message.includes("sensitive test value"),
    );
  } finally {
    store.close();
  }
});

test("real protocol child sends RPC through the configured proxy without JSON-RPC arrays", async () => {
  const methods = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const rpc = JSON.parse(body);
    assert.equal(Array.isArray(rpc), false);
    assert.equal(req.headers.host, "protocol-test.invalid");
    methods.push(rpc.method);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: rpc.id,
        result:
          rpc.method === "eth_chainId"
            ? "0x38"
            : rpc.method === "eth_blockNumber"
              ? "0x1"
              : null,
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const proxy = createServer(),
    sockets = new Set();
  proxy.on("connect", (req, socket, head) => {
    assert.equal(req.url, "protocol-test.invalid:80");
    sockets.add(socket);
    const upstream = connect(server.address().port, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    sockets.add(upstream);
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const protocol = createProtocol({
      getNetwork: async () => ({
        settings: {
          walletProxyMode: "manual",
          walletProxyUrl: `http://127.0.0.1:${proxy.address().port}`,
        },
      }),
      run: (file, args, options) =>
        runJson(file, [...args, "--rpc-url", "http://protocol-test.invalid"], {
          ...options,
          timeoutMs: 5000,
        }),
    });
    const result = await protocol("receipt", { hash: "0x" + "11".repeat(32) });
    assert.equal(result.status, "PENDING_OR_UNKNOWN");
    assert.ok(
      methods.includes("eth_chainId") &&
        methods.includes("eth_getTransactionReceipt"),
    );
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => proxy.close(resolve));
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("protocol stderr errors are preserved instead of parsing an empty JSON result", async () => {
  await assert.rejects(
    runJson(process.execPath, [
      "-e",
      "process.stderr.write('RPC_INVALID_JSON: upstream returned empty body\\n');process.exitCode=1",
    ]),
    /RPC_INVALID_JSON: upstream returned empty body/,
  );
});
test("protocol helpers inherit the wallet proxy and strip injected runtime/TLS settings", async () => {
  const p = createProtocol({
    getNetwork: async () => ({ systemProxy: "PROXY 127.0.0.1:7890" }),
    run: async (_file, args, options) => {
      assert.ok(args[0].endsWith("runtime/protocol-entry.mjs"));
      assert.equal(args[1], "token-info");
      assert.equal(options.env.https_proxy, "http://127.0.0.1:7890");
      assert.equal(options.env.ELECTRON_RUN_AS_NODE, "1");
      assert.equal(options.env.NODE_TLS_REJECT_UNAUTHORIZED, undefined);
      return { decimals: 18 };
    },
  });
  assert.equal(
    (await p("token-info", { token: "0x" + "11".repeat(20) })).decimals,
    18,
  );
});
test("wallet preflight accepts real ISO expiry, seconds and milliseconds but rejects expired/missing dates", async () => {
  const now = 1800000000,
    from = "0x" + "11".repeat(20);
  for (const [expiry, expected] of [
    [new Date((now + 600) * 1000).toISOString(), true],
    [now + 600, true],
    [(now + 600) * 1000, true],
    [now - 1, false],
    [null, false],
    ["invalid", false],
  ]) {
    const result = await walletCheck(
      { from },
      {
        now: () => now,
        run: async (args) => {
          const data =
            args[0] === "cli-check"
              ? { currentCliVersion: "1.12.1", needUpdateCli: false }
              : args[1] === "status"
                ? { status: "CONNECTED" }
                : args[1] === "address"
                  ? { addresses: [{ binanceChainId: "56", address: from }] }
                  : args[1] === "settings"
                    ? {
                        sessionExpireTime: new Date(
                          (now + 600) * 1000,
                        ).toISOString(),
                        developerModeQuotaUsed: 0,
                        tradeAllTokens: true,
                        devMode: {
                          enabled: true,
                          expiresAt: expiry,
                          dailyLimit: 1000,
                        },
                      }
                    : args[1] === "tx-lock"
                      ? { status: "UNLOCKED" }
                      : { claimed: true };
          return { success: true, data };
        },
      },
    );
    assert.equal(result.canPreview, expected, String(expiry));
  }
});
test("human sell amounts use verified decimals without floating point; failed reads never reach wallet preview", async () => {
  const store = new Store(":memory:"),
    from = "0x" + "11".repeat(20),
    token = "0x" + "22".repeat(20);
  let decimals = 18,
    captured,
    previews = 0;
  const wallet = {
    status: async () => ({ status: "CONNECTED" }),
    address: async () => ({
      addresses: [{ binanceChainId: "56", address: from }],
    }),
    preview: async () => {
      previews++;
      return { requestId: "fixture" };
    },
  };
  const orders = new Orders(store, wallet, async (command, input) => {
    if (command === "wallet-check") return { canPreview: true };
    assert.equal(command, "prepare-trade");
    captured = (
      await tradeUnits(
        {
          read: async () => {
            if (decimals === -1) throw Error("RPC unavailable");
            return [BigInt(decimals), "TOKEN"];
          },
        },
        input,
      )
    ).input;
    const now = Math.floor(Date.now() / 1000);
    return {
      kind: "unsigned-transaction-plan",
      chainId: 56,
      blockNumber: 1,
      blockHash: "0x" + "aa".repeat(32),
      blockTimestamp: now,
      expiresAt: now + 120,
      transactions: [
        { chainId: 56, from, to: token, value: "0", data: "0x12345678" },
      ],
    };
  });
  try {
    const intent = {
      operation: "trade",
      input: {
        token,
        side: "sell",
        amountDecimal: "176373.444877",
        slippageBps: 500,
      },
    };
    await orders.preview(intent);
    assert.equal(captured.amount, "176373444877000000000000");
    assert.equal(captured.slippageBps, 500);
    decimals = 6;
    await orders.preview(intent);
    assert.equal(captured.amount, "176373444877");
    decimals = 5;
    await assert.rejects(orders.preview(intent), /精度/);
    decimals = -1;
    await assert.rejects(orders.preview(intent), /RPC unavailable/);
    assert.equal(previews, 2);
  } finally {
    store.close();
  }
});
