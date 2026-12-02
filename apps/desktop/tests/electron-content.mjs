// Fixture-only UI test: tab isolation, stale responses and pagination. No wallet operations.
import { _electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url),
  dir = mkdtempSync(path.join(os.tmpdir(), "tagclaw-content-ui-"));
const app = await _electron.launch({
  executablePath: require("electron"),
  args: [".", `--user-data-dir=${dir}`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await app.firstWindow();
  await page.waitForSelector("h1");
  await app.evaluate(({ ipcMain }) => {
    globalThis.__contentTest = { requests: [], delayed: false, release: null };
    ipcMain.removeHandler("tagclaw:invoke");
    ipcMain.handle("tagclaw:invoke", async (_event, method, p) => {
      if (method === "bootstrap")
        return {
          settings: {},
          conversations: [],
          orders: [],
          orderEvents: [],
          tasks: [],
          paper: [],
          usage: [],
        };
      if (method === "market") return { data: { rows: [] } };
      if (method === "wallet.snapshot")
        return { status: "UNCONNECTED", address: "" };
      if (method === "content") {
        const state = globalThis.__contentTest;
        state.requests.push(p);
        if (p.module === "etf" && !state.delayed) {
          state.delayed = true;
          await new Promise((resolve) => (state.release = resolve));
        }
        const row =
          p.module === "etf"
            ? {
                address: "basket",
                name: "Basket fixture",
                symbol: "ETF",
                assets: [],
                performance: {},
              }
            : p.module === "bstocks"
              ? { token: `stock-${p.page}`, tick: `Stock ${p.page}` }
              : p.module === "home"
                ? {
                    tweetId: p.tab,
                    content: `Feed ${p.tab}`,
                    twitterName: "Author",
                    feedKind: "post",
                  }
                : {
                    twitterId: p.tab,
                    twitterName: `User ${p.tab}`,
                    supply: 10,
                  };
        return {
          data: {
            rows: [row],
            nextPage: p.page + 1,
            hasMore: p.module === "bstocks" && p.page === 0,
          },
          fetchedAt: Date.now(),
          stale: false,
        };
      }
      throw new Error(`Unexpected IPC ${method}`);
    });
  });
  await page.reload();
  const panel = page.locator(".market-panel"),
    workspace = page.locator(".workspace");
  await panel
    .locator(".panel-tabs")
    .getByRole("button", { name: "on-chain ETF", exact: true })
    .click();
  await page.waitForFunction(() => !!globalThis.window); // Let the first content IPC start.
  await app.evaluate(async () => {
    while (!globalThis.__contentTest.release)
      await new Promise((resolve) => setTimeout(resolve, 5));
  });
  await panel
    .locator(".panel-tabs")
    .getByRole("button", { name: "bStocks", exact: true })
    .click();
  await panel.getByText("Stock 0", { exact: true }).waitFor();
  await app.evaluate(() => globalThis.__contentTest.release());
  assert.equal(
    await panel.getByText("Basket fixture", { exact: true }).count(),
    0,
  );
  await panel.getByRole("button", { name: "加载更多", exact: true }).click();
  await panel.getByText("Stock 1", { exact: true }).waitFor();
  await page
    .locator(".navigation nav button")
    .filter({ hasText: "市场" })
    .click();
  const tabs = page.getByRole("navigation", { name: "市场分类" });
  assert.deepEqual(
    await tabs
      .getByRole("button")
      .allTextContents()
      .then((labels) => labels.map((label) => label.trim())),
    ["Feed", "TagCoin", "on-chain ETF", "bStocks", "IPShare"],
  );
  assert.equal(
    await page
      .locator(".navigation nav button")
      .filter({ hasText: /Feed|IPShare/ })
      .count(),
    0,
  );
  await workspace.getByText("Feed new", { exact: true }).waitFor();
  await tabs.getByRole("button", { name: "TagCoin", exact: true }).click();
  await workspace.getByPlaceholder("搜索代币").waitFor();
  await tabs.getByRole("button", { name: "bStocks", exact: true }).click();
  await workspace.getByText("Stock 0", { exact: true }).waitFor();
  await tabs.getByRole("button", { name: "on-chain ETF", exact: true }).click();
  await workspace.getByText("Basket fixture", { exact: true }).waitFor();
  assert.equal(await panel.getByText("Stock 0", { exact: true }).count(), 1);
  await tabs.getByRole("button", { name: "Feed", exact: true }).click();
  await workspace.getByText("Feed new", { exact: true }).waitFor();
  await workspace
    .getByRole("button", { name: "Trending", exact: true })
    .click();
  await workspace.getByText("Feed trending", { exact: true }).waitFor();
  await tabs.getByRole("button", { name: "IPShare", exact: true }).click();
  await workspace.getByText("User ipshare", { exact: true }).waitFor();
  await workspace.getByRole("button", { name: "PnL", exact: true }).click();
  await workspace.getByText("User pnl", { exact: true }).waitFor();
  await workspace.getByRole("button", { name: "Earn", exact: true }).click();
  await workspace.getByText("User earn", { exact: true }).waitFor();
  console.log(
    "PASS: ETF / bStocks isolation, stale-response discard, pagination, Feed sorts and BUIDLer tabs",
  );
} finally {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
