// Simulate identity/grant/quote responses only. No external wallet requests.
import { _electron } from "playwright";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
const dir = await mkdtemp(path.join(tmpdir(), "tagclaw-trade-ticket-"));
let app;
try {
  app = await _electron.launch({
    executablePath:
      process.env.TAGCLAW_EXECUTABLE ||
      createRequire(import.meta.url)("electron"),
    args: [
      ...(process.env.TAGCLAW_EXECUTABLE ? [] : ["."]),
      "--user-data-dir=" + dir,
    ],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
  });
  const page = await app.firstWindow();
  await app.evaluate(({ ipcMain }) => {
    const address = "0x" + "11".repeat(20);
    const state = {
      desktop: { account: null, tradingWallet: null },
      settings: {},
      orders: [],
      tasks: [],
      conversations: [],
      orderEvents: [],
      usage: [],
      paper: [],
    };
    globalThis.__ticketCalls = [];
    globalThis.__loginFixture = () => (state.desktop.account = { id: "7" });
    ipcMain.removeHandler("tagclaw:invoke");
    ipcMain.handle("tagclaw:invoke", (_event, m, p) => {
      if (m === "bootstrap") return state;
      if (m === "market") return { data: { rows: [] } };
      if (m === "wallet.snapshot")
        return state.desktop.account
          ? { status: "CONNECTED", address }
          : { status: "UNCONNECTED", address: "" };
      if (m === "protocol.query" && p.command === "price")
        return {
          chainId: 56,
          token: p.input.token,
          quoteType: "spot-not-execution",
          blockNumber: 123,
          priceInBnb: "0.025",
        };
      if (m === "desktop.grant") {
        globalThis.__ticketCalls.push("grant");
        state.desktop.tradingWallet = address;
        return true;
      }
      if (m === "order.preview") {
        globalThis.__ticketCalls.push(p);
        const token = p.input.token;
        state.orders = [
          {
            id: "test",
            from: address,
            status: "PREVIEW",
            intent: p,
            plan: {
              token,
              action: "v10-agent-sell",
              tradeUnits: {
                side: "sell",
                token: { address: token, decimals: 6, symbol: "TEST" },
              },
              expiresAt: Math.floor(Date.now() / 1000) + 300,
            },
            payload: {
              review: {
                quote: {
                  amountIn: "1234500",
                  minimumOut: "2500000000000000",
                  slippageBps: 125,
                },
              },
              transaction: { to: token, value: "0" },
            },
          },
        ];
        return { id: "test" };
      }
      throw Error("Unexpected IPC " + m);
    });
  });
  await page.reload();
  await page.getByRole("button", { name: /◈.*Binance Agentic Wallet/ }).click();
  await page.getByRole("button", { name: /发行与协议/ }).click();
  const ticket = page.getByRole("form", { name: "BNB Chain 交易单" });
  const token = "0x" + "22".repeat(20);
  await ticket.getByRole("button", { name: "登录 TagAI 以准备交易" }).waitFor();
  await ticket.getByLabel("代币合约地址").fill(token);
  await ticket.getByRole("button", { name: "查询链上参考价" }).click();
  await ticket
    .getByRole("status")
    .filter({ hasText: "0.025 BNB / 代币" })
    .waitFor();
  assert.deepEqual(await app.evaluate(() => globalThis.__ticketCalls), []);
  await ticket.getByLabel("代币合约地址").fill("0x" + "44".repeat(20));
  assert.equal(await ticket.getByRole("status").count(), 0);
  await app.evaluate(() => globalThis.__loginFixture());
  await page.reload();
  await page.getByRole("button", { name: /◈.*Binance Agentic Wallet/ }).click();
  await page.getByRole("button", { name: /发行与协议/ }).click();
  await ticket.getByLabel("代币合约地址").fill(token);
  await ticket.getByLabel("支付数量（BNB）", { exact: true }).fill("2");
  await ticket.getByLabel("交易方向").selectOption("sell");
  assert.equal(await ticket.getByLabel("卖出数量（代币）").inputValue(), "");
  await ticket.getByLabel("卖出数量（代币）").fill("1.2345");
  await ticket.getByLabel("滑点上限（%）").fill("1.25");
  assert.deepEqual(await app.evaluate(() => globalThis.__ticketCalls), []);
  await ticket
    .getByRole("button", { name: "授权当前钱包用于 Agent 交易" })
    .click();
  assert.deepEqual(await app.evaluate(() => globalThis.__ticketCalls), [
    "grant",
  ]);
  const preview = ticket.getByRole("button", { name: "生成交易预览" });
  await ticket.getByLabel("滑点上限（%）").fill("50.01");
  assert.ok(await preview.isDisabled());
  await ticket.getByLabel("滑点上限（%）").fill("1.25");
  await preview.click();
  await page.getByText("1.2345 TEST (ERC20)", { exact: true }).waitFor();
  await page.getByText("0.0025 BNB", { exact: true }).waitFor();
  assert.deepEqual(await app.evaluate(() => globalThis.__ticketCalls), [
    "grant",
    {
      operation: "trade",
      input: { token, side: "sell", amountDecimal: "1.2345", slippageBps: 125 },
    },
  ]);
  console.log(
    "PASS: existing wallet → explicit grant → decimal sell ticket → minimum received; no execute request or model key.",
  );
} finally {
  await app?.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
}
