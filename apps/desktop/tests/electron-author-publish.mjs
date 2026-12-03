// Full web build required (TAGCLAW_WEB_DIST). The IdP result and persistence
// are fixtures; the official login page, PKCE, desktop session, editor,
// publish UI, ZIP submission, account and directory endpoints are real.
import { _electron, chromium } from "playwright";
import { get } from "node:http";
import { createRequire } from "node:module";
import {
  mkdtemp,
  mkdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { fixtureGamesApi } from "./game-distribution-e2e.mjs";
const require = createRequire(import.meta.url);
const backend = createRequire(
  process.env.TAGCLAW_API_PACKAGE ||
    new URL("../../../../tiptag-api/package.json", import.meta.url),
);
const express = backend("express");
const dist = await realpath(process.env.TAGCLAW_WEB_DIST || "");
assert.ok((await stat(path.join(dist, "index.html"))).isFile());
const dir = await mkdtemp(path.join(tmpdir(), "tagclaw-author-ui-"));
const storage = process.env.TAGCLAW_GAMES_QA_DIR
  ? await backend("./test/fixtures/isolated-game-db.cjs")(process.env.TAGCLAW_GAMES_QA_DIR)
  : null;
const liveDual = process.env.STUDIO_LIVE_DUAL_PORTFOLIO === "1";
const sampleAddress = "0x000000000000000000000000000000000000dead"; // public test address, never presented as a real user
if (liveDual) {
  assert.ok(storage, "An isolated SQL/Redis fixture account is required");
  await storage.pool.execute("UPDATE account SET eth_addr=? WHERE twitter_id='fixture'", [sampleAddress]);
}
const { api, base, db } = await fixtureGamesApi(storage);
const published = async () => {
  const r = await fetch(base + "/games");
  assert.equal(r.status, 200);
  return r.json();
};
const web = express();
web.use(express.static(dist));
web.get(["/bsc/account/login", "/bsc/desktop-account", "/bsc/games/:id"], (_q, r) =>
  r.sendFile(path.join(dist, "index.html")),
);
const site = await new Promise((r) => {
  const s = web.listen(0, "127.0.0.1", () => r(s));
});
const player = await new Promise((r) => {
  const s = backend("./server/game-player")
    .playerApp({ domain: "tagclaw-play.invalid", db })
    .listen(0, "127.0.0.1", () => r(s));
});
let app, browser;
try {
  app = await _electron.launch({
    executablePath: require("electron"),
    args: [
      fileURLToPath(new URL("./fixtures/acceptance-host.cjs", import.meta.url)),
      "--user-data-dir=" + dir,
    ],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "",
      TAGCLAW_FIXTURE_API: base,
    },
  });
  const page = await app.firstWindow();
  await app.evaluate(
    ({ app }, { origin, base }) => {
      app.on("session-created", (s) => {
        s.protocol.handle("https", async (req) => {
          const u = new URL(req.url);
          // Never forward fixture credentials or login requests to the network.
          if (u.origin === "https://tagai.fun")
            return fetch(origin + u.pathname + u.search);
          if (u.origin === "https://bsc-api.tagai.fun" && u.pathname === "/tagclaw/desktop/me" && req.method === "GET")
            return fetch(base + "/me");
          if (
            u.origin === "https://bsc-api.tagai.fun" &&
            u.pathname === "/tagclaw/desktop/code"
          ) {
            const h = {
              "Access-Control-Allow-Origin": "https://tagai.fun",
              "Access-Control-Allow-Headers": "content-type,accesstoken",
              "Access-Control-Allow-Methods": "OPTIONS,POST",
            };
            if (req.method === "OPTIONS")
              return new Response(null, { status: 204, headers: h });
            const r = await fetch(base + "/code", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                accesstoken: req.headers.get("accesstoken"),
              },
              body: await req.text(),
            });
            return new Response(await r.text(), {
              status: r.status,
              headers: { ...h, "content-type": "application/json" },
            });
          }
          return new Response(null, { status: 404 });
        });
      });
    },
    { origin: "http://127.0.0.1:" + site.address().port, base },
  );
  const opened = app.waitForEvent("window");
  await page
    .getByRole("button", { name: "登录 TagAI 主账号", exact: true })
    .click();
  const popup = await opened;
  await popup
    .getByText("Protected by", { exact: true })
    .waitFor({ timeout: 45000 });
  assert.equal(
    await popup.evaluate(() => sessionStorage.getItem("login-redirect")),
    "/bsc/account/login",
  );
  assert.equal(new URL(popup.url()).pathname, "/bsc/account/login");
  assert.equal(await popup.getByRole("heading", {name:"登录 TagAI 主账号"}).count(),1);
  assert.equal(await popup.getByRole("button", {name:/Log in with Twitter/i}).count(),1);
  assert.equal(await popup.locator('input[type="email"]:visible').count(),1);
  assert.equal(await popup.locator(".el-dialog:visible, nav:visible").count(),0);
  assert.doesNotMatch(await popup.locator("body").innerText(),/Unable to load Blinks|授权交易|Blinks/i);
  assert.equal(await popup.evaluate(() => typeof window.tagclaw), "undefined");
  // Simulate ONLY provider completion as if TagAI just persisted a web
  // account. No private account, real OTP, keys or wallet are used.
  await popup.evaluate(() =>
    localStorage.setItem(
      "accountInfo",
      JSON.stringify({
        twitterId: "fixture",
        twitterName: "Fixture author",
        accessToken: "fixture-login",
      }),
    ),
  );
  await popup.reload({ waitUntil: "commit" }).catch(() => {});
  await page.waitForFunction(
    async () =>
      (await window.tagclaw.invoke("bootstrap")).desktop.account?.id === "9",
    null,
    { timeout: 35000 },
  );
  assert.equal(
    (await page.evaluate(() => window.tagclaw.invoke("bootstrap"))).desktop
      .tradingWallet,
    null,
  );
  if (liveDual) {
    await page.getByRole("button", { name: /◈.*资产/ }).click();
    const tag = page.getByRole("region", {name: "TagAI 账户资产"});
    await tag.getByText(sampleAddress, {exact:true}).or(tag.getByRole("alert")).first().waitFor({timeout:45000});
    if (await tag.getByRole("alert").count()) throw Error("TagAI asset load: " + await tag.getByRole("alert").innerText());
    const coreTable = tag.getByRole("table", {name:"TagAI 基础资产"});
    await coreTable.locator("tbody tr").first().waitFor({timeout:45000});
    assert.equal(await coreTable.locator("tbody tr").count(),3);
    assert.match(await tag.innerText(),/BSC 区块 [1-9]\d+/);
    const baw = page.getByRole("region", {name:"Binance Agentic Wallet 资产"});
    await baw.getByText(/^0x[a-f0-9]{40}$/i).waitFor({timeout:45000});
    assert.notEqual((await baw.locator("p.mono").innerText()).toLowerCase(), sampleAddress);
    await baw.locator(".balance-table tbody tr").first().or(baw.getByText("当前 Binance 钱包未报告非零 BSC 资产。")).first().waitFor({timeout:45000});
    assert.equal((await page.evaluate(()=>window.tagclaw.invoke("bootstrap"))).desktop.tradingWallet,null);
    console.log("Same Electron window: TagAI fixture identity + real BSC balances at a distinct public sample address; existing Binance session returned balances, no signing or grant.");
  }
  await page.evaluate(() =>
    window.tagclaw.invoke("wallet.pause", { paused: true }),
  );
  if (liveDual) {
    await page.getByRole("button", {name: "刷新", exact: true}).click();
    await page.getByText("未连接 Binance 钱包，不影响查看 TagAI 资产。").waitFor();
    await page.getByRole("table", {name:"TagAI 基础资产"}).waitFor({timeout:45000});
    assert.equal(await page.locator(".wallet-login:visible").count(),0);
    console.log("Pausing Binance kept TagAI base balances visible and did not prompt for a wallet.");
  }
  console.log(
    "Actual TagAI login dialog → fixture provider completion → PKCE → native account; no trade grant.",
  );
  await page.getByRole("button", { name: /游戏工作室/ }).click();
  let editor;
  for (let i = 0; i < 200 && !editor; i++) {
    editor = app
      .context()
      .pages()
      .find((p) => p.url().includes("/dist/renderer/index.html"));
    if (!editor) await page.waitForTimeout(200);
  }
  assert.ok(editor);
  await editor.locator(".home-page").first().waitFor();
  const game = path.join(dir, "project");
  await mkdir(game);
  await writeFile(
    path.join(game, "index.html"),
    "<button onclick='this.textContent=44'>Play</button>",
  );
  const id = await editor.evaluate(async (workspacePath) => {
    const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
    const r = await fetch(daemonUrl + "/projects", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        workspacePath,
        type: "web-game",
        name: "Native publish fixture",
      }),
    });
    if (!r.ok) throw Error("Project registration failed");
    return (await r.json()).id;
  }, game);
  await page.getByRole("button", { name: "项目", exact: true }).click();
  await editor
    .getByText("Native publish fixture", { exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await editor.locator(".project-frame").waitFor();
  assert.ok(editor.url().includes(id));
  await app.evaluate(({ dialog }) => {
    globalThis.__reviews = [];
    dialog.showMessageBox = async (_win, options) => {
      if (
        options.message !== "将此游戏发布到 TagAI？" ||
        !options.detail.includes("Fixture author")
      )
        throw Error("Unexpected author review");
      globalThis.__reviews.push(options.message);
      return { response: globalThis.__reviews.length === 1 ? 0 : 1 };
    };
  });
  const publish = page.getByRole("button", {
    name: "发布到 TagAI",
    exact: true,
  });
  await publish.click();
  await publish.waitFor();
  assert.equal(await app.evaluate(() => globalThis.__reviews.length), 1);
  assert.equal((await published()).length, 0);
  await publish.click();
  await page
    .getByRole("button", { name: "已发布 · 查看 TagAI 作品" })
    .waitFor();
  const games = await published();
  assert.equal(games.length, 1);
  assert.equal(games[0].authorId, "9");
  await page.getByRole("button", { name: "社区", exact: true }).click();
  await page
    .getByRole("button", { name: "Native publish fixture", exact: true })
    .waitFor();
  console.log(
    "Real IDE publish button: cancel produced no upload; confirm published once under TagAI author; shown in Desktop community with Binance paused.",
  );
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const guest = await browser.newContext({ serviceWorkers: "block" });
  const gameId = games[0].id;
  let simulateOutage = true;
  await guest.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === "https://tagai.fun") {
      const response = await route.fetch({
        url: "http://127.0.0.1:" + site.address().port + u.pathname,
      });
      return route.fulfill({ response });
    }
    if (
      u.origin === "https://bsc-api.tagai.fun" &&
      u.pathname === "/tagclaw/desktop/games/" + gameId
    ) {
      assert.equal(route.request().headers().authorization, undefined);
      if (simulateOutage) {
        simulateOutage = false;
        return route.fulfill({ status: 503, json: { error: "fixture outage" }, headers: { "access-control-allow-origin": "https://tagai.fun" } });
      }
      const r = await fetch(base + "/games/" + gameId);
      return route.fulfill({
        status: r.status,
        json: await r.json(),
        headers: { "access-control-allow-origin": "https://tagai.fun" },
      });
    }
    if (/^[a-f0-9]{48}\.tagclaw-play\.invalid$/.test(u.hostname)) {
      const r = await new Promise((resolve, reject) =>
        get(
          {
            host: "127.0.0.1",
            port: player.address().port,
            path: u.pathname,
            headers: { host: u.hostname },
          },
          resolve,
        ).on("error", reject),
      );
      const chunks = [];
      for await (const chunk of r) chunks.push(chunk);
      return route.fulfill({
        status: r.statusCode,
        headers: r.headers,
        body: Buffer.concat(chunks),
      });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  const anonymous = await guest.newPage();
  await anonymous.goto("https://tagai.fun/bsc/games/" + gameId, {
    waitUntil: "domcontentloaded",
  });
  await anonymous.getByRole("button", { name: "重试", exact: true }).click();
  await anonymous.getByRole("button", { name: "开始试玩" }).click();
  const iframe = anonymous.frameLocator(
    "iframe[title='Native publish fixture']",
  );
  await iframe.getByRole("button", { name: "Play" }).click();
  await iframe.getByRole("button", { name: "44", exact: true }).waitFor();
  console.log(
    "Same native publication → full TagAI production web build → guest played 44 on isolated player domain.",
  );
  await page.getByRole("button", { name: "我的发布" }).click();
  await app.evaluate(({ dialog }) => {
    globalThis.__withdrawReviews = 0;
    dialog.showMessageBox = async (_w, opts) => {
      if (opts.message !== "从 TagAI 下架此游戏？" || !opts.detail.includes("Native publish fixture") || opts.defaultId !== 0)
        throw Error("Unexpected withdrawal confirmation");
      return { response: ++globalThis.__withdrawReviews === 1 ? 0 : 1 };
    };
  });
  const down = page.getByRole("button", { name: "下架", exact: true });
  await down.click();
  await page.waitForFunction(() => ![...document.querySelectorAll("button")].find(b => b.textContent.trim() === "下架")?.disabled);
  assert.equal((await published()).length, 1);
  await down.click();
  await page.getByText("游戏已从 TagAI 下架，本机项目仍保留。").waitFor();
  assert.equal((await published()).length, 0);
  assert.equal((await fetch(base + "/games/" + gameId)).status, 404);
  await anonymous.reload({ waitUntil: "domcontentloaded" });
  await anonymous.getByText("作品不存在或已下架。", { exact: true }).waitFor();
  assert.equal(await anonymous.locator("iframe.game-frame").count(), 0);
  console.log("Native author withdrawal: cancel retained publication, confirm withdrew it without a Binance wallet.");
} finally {
  await browser?.close();
  await app?.close();
  for (const s of [api, site, player]) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  await storage?.close();
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
