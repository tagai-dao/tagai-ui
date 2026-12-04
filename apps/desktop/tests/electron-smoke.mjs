import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import path from "node:path";
const require = createRequire(import.meta.url);
const { _electron: electron } = require(
  process.env.PLAYWRIGHT_MODULE || "playwright",
);
const directory = mkdtempSync(path.join(tmpdir(), "tagclaw-electron-"));
const launchOptions = {
  executablePath: process.env.TAGCLAW_EXECUTABLE || require("electron"),
  args: [".", `--user-data-dir=${directory}`],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
};
if (process.env.TAGCLAW_FINDER_ENV === "1") {
  launchOptions.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  for (const key of [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
    "NODE_OPTIONS",
    "NODE_PATH",
    "NODE_TLS_REJECT_UNAUTHORIZED",
  ])
    delete launchOptions.env[key];
}
let application = await electron.launch(launchOptions);
try {
  const page = await application.firstWindow();
  await page.waitForSelector("h1");
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const state = await page.evaluate(() => window.tagclaw.invoke("bootstrap"));
  assert.equal(state.hasKey, false);
  const capability = await page.evaluate(() => window.tagclaw.invoke("skills"));
  assert.equal(capability.chainId, 56);
  const wallet = await page.evaluate(async () => {
    try {
      return await window.tagclaw.invoke("wallet.snapshot");
    } catch (error) {
      return { unavailable: error.message };
    }
  });
  assert.ok(
    wallet.unavailable ||
      ["UNCONNECTED", "CONNECTED", "CREATING"].includes(wallet.status),
  );
  if (wallet.unavailable)
    assert.match(
      wallet.unavailable,
      /timeout|fetch|connect|network|ENOTFOUND|EAI_AGAIN|keychain|keyring|credential|ECONN|5\d\d|illegal parameter/i,
      "unexpected wallet integration failure",
    );
  if (wallet.unavailable)
    console.log(JSON.stringify({ walletReadUnavailable: wallet.unavailable }));
  if (process.env.EXPECT_WALLET_CONNECTED === "1") {
    assert.equal(
      wallet.status,
      "CONNECTED",
      "existing shared wallet session must be reusable",
    );
    assert.match(wallet.address, /^0x[0-9a-f]{40}$/i);
    console.log(
      JSON.stringify({
        walletSessionReused: true,
        addressSuffix: wallet.address.slice(-4),
      }),
    );
  }
  // Local pause must not invoke global signout or affect the shared session.
  await page.evaluate(() =>
    window.tagclaw.invoke("wallet.pause", { paused: true }),
  );
  assert.equal(
    (await page.evaluate(() => window.tagclaw.invoke("wallet.snapshot")))
      .status,
    "PAUSED",
  );
  await page.evaluate(() =>
    window.tagclaw.invoke("wallet.pause", { paused: false }),
  );
  if (process.env.EXPECT_WALLET_CONNECTED === "1")
    assert.equal(
      (await page.evaluate(() => window.tagclaw.invoke("wallet.snapshot")))
        .status,
      "CONNECTED",
    );
  await page.waitForTimeout(2500);
  const security = await application.evaluate(({ BrowserWindow }) => {
    const preferences =
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
    return {
      sandbox: preferences.sandbox,
      contextIsolation: preferences.contextIsolation,
      nodeIntegration: preferences.nodeIntegration,
    };
  });
  assert.deepEqual(security, {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  });
  await page.screenshot({ path: path.join(directory, "home.png") });
  await page.getByRole("button", { name: "⚙ 设置" }).click();
  await page.getByRole("navigation", {name:"设置分类"}).getByRole("button",{name:"Agent",exact:true}).click();
  await page.getByRole("button",{name:"关闭设置"}).click();
  await page.evaluate(() => window.tagclaw.invoke("secret.save",{key:"desktop-test-placeholder-not-a-real-api-key"}));
  await page.getByRole("button", { name: /◈.*Binance Agentic Wallet/ }).click();
  await page.locator("nav button").filter({ hasText: "任务" }).click();
  await page.getByPlaceholder("准确代币 tick").fill("AIPRO");
  await page.getByRole("button", { name: "添加监控", exact: true }).click();
  await page.waitForTimeout(500);
  const created = await page.evaluate(() => window.tagclaw.invoke("bootstrap"));
  assert.equal(created.tasks.length, 1, await page.locator("main").innerText());
  await page.getByRole("button", { name: "全部暂停", exact: true }).click();
  const paused = await page.evaluate(() => window.tagclaw.invoke("bootstrap"));
  assert.equal(paused.tasks[0].status, "paused");
  assert.equal(errors.length, 0, errors.join("\n"));
  assert.equal(paused.hasKey, true);
  await application.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      globalThis.__tagclawExternalUrl = url;
    };
  });
  const opaqueUrl =
    "https://WEB3.BINANCE.COM:443/en/agent-login?url=https%3A%2F%2Fexample.com%2F&expireAt=12345";
  await page.evaluate(
    (url) => window.tagclaw.invoke("external.open", { url }),
    opaqueUrl,
  );
  assert.equal(
    await application.evaluate(() => globalThis.__tagclawExternalUrl),
    opaqueUrl,
    "wallet login links must be opened verbatim",
  );
  // Insert an isolated fake preview and reject the native confirmation. No
  // wallet execution path or real transaction is invoked by this test.
  await application.evaluate(({ app, dialog }) => {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite"),
      path = process.getBuiltinModule("node:path");
    const db = new DatabaseSync(
      path.join(app.getPath("userData"), "desktop.sqlite"),
    );
    const row = {
      id: "native-gate-test",
      status: "PREVIEW",
      fingerprint: "test-fingerprint",
      from: "0x" + "11".repeat(20),
      plan: {
        action: "approve-agent-wrapper",
        token: "0x" + "22".repeat(20),
        tradeUnits: {
          side: "sell",
          token: {
            address: "0x" + "22".repeat(20),
            decimals: 6,
            symbol: "TEST",
          },
        },
      },
      payload: {
        review: { quote: { minimumOut: "999" } },
        rebuildAfterConfirmation: true,
        transaction: {
          to: "0x" + "22".repeat(20),
          value: "0",
          data:
            "0x095ea7b3" +
            "0".repeat(24) +
            "33".repeat(20) +
            (1250000).toString(16).padStart(64, "0"),
        },
      },
      preview: { requestId: "not-real" },
    };
    db.prepare("INSERT INTO documents VALUES(?,?,?,?)").run(
      "order",
      row.id,
      JSON.stringify(row),
      Date.now(),
    );
    db.close();
    globalThis.__tagclawNativeConfirmCalls = 0;
    dialog.showMessageBox = async (_parent, options) => {
      globalThis.__tagclawNativeConfirmCalls++;
      globalThis.__tagclawReviewDetail = options.detail;
      return { response: 0 };
    };
  });
  const rejected = await page.evaluate(async () => {
    try {
      await window.tagclaw.invoke("order.execute", {
        id: "native-gate-test",
        fingerprint: "test-fingerprint",
      });
      return "not rejected";
    } catch (error) {
      return error.message;
    }
  });
  assert.match(rejected, /用户取消/);
  const review = await application.evaluate(
    () => globalThis.__tagclawReviewDetail,
  );
  assert.ok(review.includes("被授权地址：0x" + "33".repeat(20)));
  assert.ok(review.includes("授权额度：1.25 TEST (ERC20)"));
  assert.ok(!review.includes("最低获得："));
  assert.equal(
    await application.evaluate(() => globalThis.__tagclawNativeConfirmCalls),
    1,
  );
  await application.evaluate(({ app }) => {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite"),
      path = process.getBuiltinModule("node:path");
    const db = new DatabaseSync(
      path.join(app.getPath("userData"), "desktop.sqlite"),
    );
    db.prepare("DELETE FROM documents WHERE kind=? AND id=?").run(
      "order",
      "native-gate-test",
    );
    db.close();
  });
  await application.evaluate(({ BrowserWindow }) => {
    globalThis.__tagclawRendererRecovered = false;
    BrowserWindow.getAllWindows()[0].webContents.once("did-finish-load", () => {
      globalThis.__tagclawRendererRecovered = true;
    });
  });
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(),
  );
  let rendererRecovered = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    rendererRecovered = await application.evaluate(
      () => globalThis.__tagclawRendererRecovered,
    );
    if (rendererRecovered) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(
    rendererRecovered,
    true,
    "main process must reload the crashed renderer",
  );
  const afterCrash = await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
      'window.tagclaw.invoke("bootstrap")',
    ),
  );
  assert.equal(afterCrash.tasks[0].status, "paused");
  assert.equal(afterCrash.hasKey, true);
  await application.close();
  application = await electron.launch(launchOptions);
  const reopened = await application.firstWindow();
  await reopened.waitForSelector("h1");
  const recovered = await reopened.evaluate(() =>
    window.tagclaw.invoke("bootstrap"),
  );
  assert.equal(recovered.tasks[0].status, "paused");
  assert.equal(recovered.hasKey, true);
  await reopened.evaluate(() =>
    window.tagclaw.invoke("secret.save", { key: "" }),
  );
  await application.evaluate(({ app }) => {
    const fs = process.getBuiltinModule("node:fs"),
      path = process.getBuiltinModule("node:path");
    fs.writeFileSync(
      path.join(app.getPath("userData"), "model-key.enc"),
      "corrupt-test-placeholder",
    );
  });
  await application.close();
  application = await electron.launch(launchOptions);
  const withoutKey = await application.firstWindow();
  await withoutKey.waitForSelector("h1");
  const publicState = await withoutKey.evaluate(() =>
    window.tagclaw.invoke("bootstrap"),
  );
  assert.equal(publicState.hasKey, false);
  assert.equal(publicState.keyStored, true);
  assert.equal(publicState.tasks[0].status, "paused");
  await withoutKey.evaluate(() =>
    window.tagclaw.invoke("secret.save", { key: "" }),
  );
  const runtimePid = await application.evaluate(({ app }) => {
    const metrics = app.getAppMetrics();
    const runtime = metrics.find(
      (row) =>
        row.name === "TagClaw Agent Runtime" ||
        row.serviceName === "TagClaw Agent Runtime",
    );
    if (!runtime)
      throw new Error(
        JSON.stringify(
          metrics.map((row) => ({
            pid: row.pid,
            type: row.type,
            name: row.name,
            serviceName: row.serviceName,
          })),
        ),
      );
    return runtime.pid;
  });
  await application.evaluate(
    (_electron, pid) => process.kill(pid, "SIGTERM"),
    runtimePid,
  );
  await withoutKey
    .locator(".runtime-status")
    .filter({ hasText: "Agent 不可用" })
    .waitFor();
  const unavailable = await withoutKey.evaluate(async () => {
    try {
      await window.tagclaw.invoke("bootstrap");
      return "not rejected";
    } catch (error) {
      return error.message;
    }
  });
  assert.match(unavailable, /运行进程不可用/);
  console.log(
    JSON.stringify({
      ok: true,
      security,
      screenshot: path.join(directory, "home.png"),
      tasks: paused.tasks.length,
    }),
  );
} finally {
  await application.close();
}
// Keep screenshot evidence; all app credentials/state used a temporary directory.
