// Opt-in real read-only acceptance. Do not print addresses, balances, orders or keys.
import { _electron } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
if (
  process.env.STUDIO_LIVE_PORTFOLIO !== "1" ||
  !process.env.TAGCLAW_EXECUTABLE
)
  throw Error(
    "Set STUDIO_LIVE_PORTFOLIO=1 and TAGCLAW_EXECUTABLE to a trusted build",
  );
const dir = await mkdtemp(path.join(tmpdir(), "tagclaw-readonly-portfolio-"));
let app;
try {
  app = await _electron.launch({
    executablePath: process.env.TAGCLAW_EXECUTABLE,
    args: ["--user-data-dir=" + dir],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
  });
  const p = await app.firstWindow();
  await p.getByRole("button", { name: /◈.*资产/ }).click();
  await p.getByRole("button", { name: "登录 TagAI 查看资产" }).waitFor();
  // Verify the successful wallet branch, not merely the existence of a tab.
  await p.waitForFunction(
    () => {
      const main = document.querySelector("main");
      return (
        main &&
        /0x[a-f0-9]{40}/i.test(main.innerText) &&
        !main.innerText.includes("正在读取 Binance 钱包") &&
        (main.querySelector(".balance-table tbody tr") ||
          main.innerText.includes("未报告非零 BSC 资产")) &&
        (main.innerText.includes("近 90 天没有报告交易") ||
          main.innerText.includes("在 BscScan 核对"))
      );
    },
    null,
    { timeout: 55000 },
  );
  const info = await p.evaluate(async () => {
    const d = (await window.tagclaw.invoke("bootstrap")).desktop;
    return {
      loggedIntoTagAI: !!d.account,
      tradeGrant: !!d.tradingWallet,
      failed: !!document.querySelector("main [role=alert]"),
    };
  });
  assert.deepEqual(info, {
    loggedIntoTagAI: false,
    tradeGrant: false,
    failed: false,
  });
  assert.equal(await p.locator(".wallet-login:visible").count(), 0);
  console.log(
    "Packaged Mac app, existing Binance session: BSC assets and wallet history rendered without TagAI login, re-pairing, signing or trade grant.",
  );
} finally {
  await app?.close();
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 250,
  });
}
