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
          conversations: [],
          orders: [],
          tasks: [],
          paper: [],
          usage: [],
          settings: {},
          hasKey: false,
        };
      if (method === "market") return { data: { rows: [] } };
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
  await application.evaluate(() => {
    globalThis.__walletTest.status = "CONNECTED";
    globalThis.__walletTest.delay = true;
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByRole("button", { name: "⚙ 模型与设置" }).click();
  await page.getByRole("button", { name: "仅暂停 Desktop 使用 Binance 钱包" }).click();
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
  await page.getByRole("button", { name: "取消等待" }).click();
  await page.waitForFunction(
    () => !document.querySelector(".notice")?.textContent.includes("123456"),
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
