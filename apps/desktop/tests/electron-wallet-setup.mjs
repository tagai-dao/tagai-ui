// UI fixtures only: no real sign-in or shared credentials.
import { _electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const directory = mkdtempSync(path.join(os.tmpdir(), "tagclaw-setup-ui-"));
const app = await _electron.launch({
  executablePath: require("electron"),
  args: [".", `--user-data-dir=${directory}`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await app.firstWindow();
  await page.waitForSelector("h1");
  await app.evaluate(({ ipcMain }) => {
    const state = (globalThis.__setup = {
      installs: 0,
      signins: 0,
      verifies: 0,
      installed: false,
    });
    ipcMain.removeHandler("tagclaw:invoke");
    ipcMain.handle("tagclaw:invoke", async (_event, method, params) => {
      if (method === "bootstrap")
        return {
          settings: {},
          conversations: [
            {
              id: "layout",
              title: "消息布局验收",
              messages: [
                { role: "user", text: "请查询我的 BSC 钱包持仓。" },
                {
                  role: "assistant",
                  text: "正在通过钱包工具查询持仓，并核对最新返回的数据。",
                },
              ],
            },
          ],
          orders: [],
          tasks: [],
          usage: [],
          paper: [],
        };
      if (method === "market") return { data: { rows: [] } };
      if (method === "wallet.snapshot") {
        if (!state.installed)
          throw new Error("未找到官方 Binance Agentic Wallet CLI");
        return { status: "UNCONNECTED", address: "" };
      }
      if (method === "wallet.install") {
        state.installs++;
        if (state.installs === 1) throw new Error("下载失败，请重试");
        state.installed = true;
        return { installed: true, version: "1.12.1" };
      }
      if (method === "wallet.signin") {
        state.signins++;
        return {
          qrCodeId: "fixture",
          pairingCode: "123456",
          urlForWeb: "https://app.binance.com/uni-qr/login?url=a%2fb%2B",
        };
      }
      if (method === "external.open") {
        if (params.url !== "https://app.binance.com/uni-qr/login?url=a%2fb%2B")
          throw new Error("URL was modified");
        throw new Error("Browser unavailable fixture");
      }
      if (method === "wallet.verify") {
        state.verifies++;
        return new Promise(() => {});
      }
      if (method === "wallet.cancelLogin") return true;
      throw new Error(`Unexpected method ${method}`);
    });
  });
  await page.reload();
  await page.getByRole("button", { name: /◈.*Binance Agentic Wallet/ }).click();
  const install = page.getByRole("button", {
    name: "安装官方钱包组件并登录",
    exact: true,
  });
  await install.click();
  await page
    .getByRole("alert")
    .filter({ hasText: "下载失败" })
    .first()
    .waitFor();
  assert.equal(await app.evaluate(() => globalThis.__setup.signins), 0);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "安装组件并登录", exact: true })
    .click();
  await page.getByText("123456", { exact: true }).waitFor();
  assert.equal(await app.evaluate(() => globalThis.__setup.installs), 2);
  assert.equal(await app.evaluate(() => globalThis.__setup.signins), 1);
  assert.equal(await app.evaluate(() => globalThis.__setup.verifies), 1);
  assert.equal(
    await page.locator(".login-link").textContent(),
    "https://app.binance.com/uni-qr/login?url=a%2fb%2B",
  );
  await page.getByRole("dialog").waitFor();
  const code = await page.locator(".pairing-code strong").boundingBox();
  assert.ok(code && code.height >= 35);
  await page.getByRole("button", { name: "稍后", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "查看登录进度", exact: true })
    .click();
  await page.getByRole("dialog").waitFor();
  await page.screenshot({ path: ".local/wallet-login-dialog.png" });
  await page.getByRole("button", { name: "稍后", exact: true }).click();
  await page.getByRole("button", { name: "消息布局验收", exact: true }).click();
  const user = await page.locator(".message.user").boundingBox();
  const assistant = await page.locator(".message.assistant").boundingBox();
  assert.ok(
    user && assistant && user.x > assistant.x + 40,
    "User bubble must align right of the assistant response",
  );
  await page.screenshot({ path: ".local/chat-alignment.png" });
  console.log(
    "Wallet setup UI passed: missing component, retry and pairing handoff",
  );
} finally {
  await app.close();
  rmSync(directory, { recursive: true, force: true });
}
