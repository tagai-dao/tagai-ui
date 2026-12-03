// A public BSC read from the signed-out ticket. Never accept or request a
// wallet preview. The temporary profile's pause does not disconnect BAW.
import { _electron } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
const executablePath = process.env.TAGCLAW_EXECUTABLE;
if (!executablePath) throw Error("Set TAGCLAW_EXECUTABLE to a trusted build");
const directory = await mkdtemp(
  path.join(tmpdir(), "tagclaw-public-reference-"),
);
let app;
try {
  app = await _electron.launch({
    executablePath,
    args: ["--user-data-dir=" + directory],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
  });
  const page = await app.firstWindow();
  await page.evaluate(() =>
    window.tagclaw.invoke("wallet.pause", { paused: true }),
  );
  await page.reload();
  await page.getByRole("button", { name: /◈.*Binance Agentic Wallet/ }).click();
  await page.getByRole("button", { name: /发行与协议/ }).click();
  const ticket = page.getByRole("form", { name: "BNB Chain 交易单" });
  await ticket
    .getByLabel("代币合约地址")
    .fill("0x32ef878D527d860339818571E8DA17005110f04E");
  const start = performance.now();
  await ticket.getByRole("button", { name: "查询链上参考价" }).click();
  const result = ticket.getByRole("status").or(ticket.getByRole("alert"));
  await result.waitFor({ timeout: 100000 });
  const text = await result.innerText();
  assert.match(text, /BNB \/ 代币 · 区块 \d+/);
  await ticket.getByRole("button", { name: "登录 TagAI 以准备交易" }).waitFor();
  const state = await page.evaluate(() => window.tagclaw.invoke("bootstrap"));
  assert.equal(state.desktop.account, null);
  assert.equal(state.desktop.tradingWallet, null);
  assert.equal(state.orders.length, 0);
  console.log(
    "BUIDL: " +
      text +
      "; " +
      ((performance.now() - start) / 1000).toFixed(1) +
      "s; TagAI signed out, Binance paused, zero orders.",
  );
} finally {
  await app?.close();
  await rm(directory, { recursive: true, force: true, maxRetries: 4 });
}
