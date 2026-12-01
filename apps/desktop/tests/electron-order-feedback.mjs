// Local fixtures only. No wallet execution, confirmations or real transactions.
import { _electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { Store } from "../runtime/store.mjs";
const require = createRequire(import.meta.url),
  directory = mkdtempSync(path.join(os.tmpdir(), "tagclaw-feedback-ui-"));
const store = new Store(path.join(directory, "desktop.sqlite")),
  now = Date.now();
store.put("conversation", {
  id: "chat",
  title: "交易反馈验收",
  messages: [
    { role: "user", text: "准备第一笔交易", at: now - 70000 },
    { role: "user", text: "重新准备报价", at: now - 40000 },
  ],
});
for (const [id, status, createdAt, expiresAt] of [
  ["old", "PREVIEW", now - 60000, now / 1000 - 1],
  ["fresh", "PREVIEW", now - 30000, now / 1000 + 5],
  ["done", "CONFIRMED", now - 10000, now / 1000 + 60],
]) {
  store.put("order", {
    id,
    conversationId: "chat",
    createdAt,
    status,
    txHash: status === "CONFIRMED" ? "0x" + "aa".repeat(32) : undefined,
    receipt: { blockNumber: 123 },
    plan: { action: "fixture-sell", expiresAt },
    intent: { input: {} },
    payload: {
      review: {},
      transaction: { to: "0x" + "22".repeat(20), value: "0" },
    },
  });
}
store.close();
const app = await _electron.launch({
  executablePath: require("electron"),
  args: [".", `--user-data-dir=${directory}`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "交易反馈验收", exact: true }).click();
  await page.getByText(/交易成功，已获得 BSC 链上确认/).waitFor();
  const cards = page.locator(".order-card");
  assert.deepEqual(
    await cards.evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-order-id")),
    ),
    ["old", "fresh", "done"],
  );
  assert.equal(
    await page
      .locator('[data-order-id="old"]')
      .getByRole("button", { name: "确认并交给钱包执行" })
      .count(),
    0,
  );
  const fresh = page.locator('[data-order-id="fresh"]');
  await fresh.getByRole("button", { name: "确认并交给钱包执行" }).waitFor();
  await fresh
    .getByRole("button", { name: "确认并交给钱包执行" })
    .waitFor({ state: "hidden", timeout: 8000 });
  assert.ok((await fresh.innerText()).includes("预览已过期"));
  await page.screenshot({ path: ".local/order-feedback.png" });
  console.log(
    "PASS: chronological order cards, persisted success feedback and live expiry disablement",
  );
} finally {
  await app.close();
  rmSync(directory, { recursive: true, force: true });
}
