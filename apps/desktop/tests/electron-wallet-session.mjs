// Isolated UI state regression. Fake IPC after launch; never auth or trade.
import { _electron as electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const directory = mkdtempSync(path.join(tmpdir(), "tagclaw-session-ui-"));
const application = await electron.launch({
  executablePath: process.env.TAGCLAW_EXECUTABLE || require("electron"),
  args: [".", `--user-data-dir=${directory}`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await application.firstWindow();
  await page.waitForSelector("h1");
  await application.evaluate(({ ipcMain }) => {
    globalThis.__walletTest = {
      status: "CONNECTED",
      address: "0x" + "11".repeat(20),
      delay: false,
      snapshots: 0,
      signins: 0,
    };
    ipcMain.removeHandler("tagclaw:invoke");
    ipcMain.handle("tagclaw:invoke", async (_event, method, params) => {
      const state = globalThis.__walletTest;
      if (method === "bootstrap")
        return {
          desktop: { account: { id: "12", name: "TagAI fixture" } },
          conversations: [],
          orders: [],
          tasks: [],
          paper: [],
          usage: [],
          settings: {},
          hasKey: false,
        };
      if (method === "market") return { data: { rows: [] } };
      if (method === "desktop.assets")
        return {
          id: "12",
          state: "ready",
          address: "0x" + "22".repeat(20),
          assets: [{ key: "native", symbol: "BNB", amount: "1.125" }],
          block: 1234,
        };
      if (method === "wallet.balance")
        return [
          {
            symbol: "BAW-fixture",
            balance: "11.5",
            address: "0x" + "33".repeat(20),
            price: 0,
          },
        ];
      if (method === "wallet.history") {
        if (state.historyError) throw Error("交易记录暂不可用");
        const more = params?.cursor === "page2";
        return {
          transactions: [
            {
              txType: more ? "TRANSFER" : "SWAP",
              status: more ? "processing" : "confirmed",
              txTime: "2026-12-01T12:00:00Z",
              binanceChainId: "56",
              txHash: "0x" + (more ? "cc" : "aa").repeat(32),
            },
          ],
          nextCursor: more ? null : "page2",
          hasMore: !more,
        };
      }
      if (method === "external.open") {
        state.lastLink = params.url;
        return true;
      }
      if (method === "wallet.snapshot") {
        state.snapshots++;
        const response = {
          status: state.status,
          address: state.status === "CONNECTED" ? state.address : "",
        };
        if (state.delay)
          await new Promise((resolve) => (state.release = resolve));
        if (response.status === "NETWORK_ERROR")
          throw new Error("NETWORK_ERROR test");
        return response;
      }
      if (method === "wallet.pause") {
        state.status = params.paused ? "PAUSED" : "CONNECTED";
        return true;
      }
      if (method === "wallet.signin") {
        state.signins++;
        return { qrCodeId: "fixture", pairingCode: "123456" };
      }
      if (method === "wallet.verify")
        return new Promise((resolve) => (state.verify = resolve));
      if (method === "wallet.cancelLogin") {
        state.verify?.({ status: "UNCONNECTED" });
        return true;
      }
      throw new Error(`Unexpected test IPC ${method}`);
    });
  });
  await page.reload();
  await page.waitForFunction(() =>
    document.querySelector(".wallet-box")?.textContent.includes("CONNECTED"),
  );
  assert.equal(
    await application.evaluate(() => globalThis.__walletTest.signins),
    0,
  );
  await application.evaluate(() => {
    globalThis.__walletTest.status = "NETWORK_ERROR";
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForFunction(() =>
    document.querySelector(".wallet-box")?.textContent.includes("UNAVAILABLE"),
  );
  assert.ok(
    !(await page.locator(".wallet-box").innerText()).includes("0x1111"),
  );
  assert.equal(
    await application.evaluate(() => globalThis.__walletTest.signins),
    0,
  );
  // Old connected result must not override a pause made while refresh was in flight.
  await page.getByRole("button", { name: /◈.*资产/ }).click();
  await page.getByText("1.125", { exact: true }).waitFor();
  assert.equal(await page.locator(".wallet-login:visible").count(), 0);
  await application.evaluate(() => {
    globalThis.__walletTest.status = "CONNECTED";
  });
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await page.getByText("BAW-fixture", { exact: true }).waitFor();
  await page.getByText("SWAP", { exact: true }).waitFor();
  await page.getByRole("button", { name: "在 BscScan 核对" }).click();
  assert.equal(
    await application.evaluate(() => globalThis.__walletTest.lastLink),
    "https://bscscan.com/tx/0x" + "aa".repeat(32),
  );
  await page.getByRole("button", { name: "加载更多钱包记录" }).click();
  await page.getByText("TRANSFER", { exact: true }).waitFor();
  assert.equal(await page.getByText("SWAP", { exact: true }).count(), 1);
  await application.evaluate(() => {
    globalThis.__walletTest.historyError = true;
  });
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "钱包交易记录未能刷新" })
    .waitFor();
  assert.equal(await page.getByText("BAW-fixture", { exact: true }).count(), 1);
  assert.equal(await page.getByText("1.125", { exact: true }).count(), 1);
  assert.equal(
    await application.evaluate(() => globalThis.__walletTest.signins),
    0,
  );
  await application.evaluate(() => {
    globalThis.__walletTest.status = "CONNECTED";
    globalThis.__walletTest.delay = true;
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: "⚙ 模型与设置" }).click();
  await page
    .getByRole("button", { name: "仅暂停 Desktop 使用 Binance 钱包" })
    .click();
  await application.evaluate(() => {
    globalThis.__walletTest.delay = false;
    globalThis.__walletTest.release?.();
  });
  await page.waitForFunction(() =>
    document.querySelector(".wallet-box")?.textContent.includes("PAUSED"),
  );
  assert.ok(
    !(await page.locator(".wallet-box").innerText()).includes("0x1111"),
  );
  await page.locator(".settings .card-heading button").click();
  await application.evaluate(() => {
    globalThis.__walletTest.status = "UNCONNECTED";
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForFunction(() =>
    document.querySelector(".wallet-box")?.textContent.includes("UNCONNECTED"),
  );
  await page
    .getByRole("button", { name: "连接 Binance Wallet", exact: true })
    .click();
  await page.getByRole("button", { name: "取消本次登录" }).click();
  await page.waitForFunction(
    () => !document.querySelector(".wallet-login .pairing-code"),
  );
  await page.waitForFunction(() =>
    document.querySelector(".wallet-box")?.textContent.includes("UNCONNECTED"),
  );
  assert.equal(
    await application.evaluate(() => globalThis.__walletTest.signins),
    1,
  );
  console.log(
    JSON.stringify({
      ok: true,
      autoReuse: true,
      networkErrorClearsAddress: true,
      staleRefreshCannotUndoPause: true,
      loginCancelled: true,
    }),
  );
} finally {
  await application.close();
  rmSync(directory, { recursive: true, force: true });
}
