// Called with actual exports from the embedded IDE. Only persistence and the
// pre-existing web account are fixtures: publication, ZIP decoding, delivery,
// Vue detail component, anonymous Chromium and browser input are real.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
import vue from "@vitejs/plugin-vue";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const req = createRequire(
  process.env.TAGCLAW_API_PACKAGE ||
    fileURLToPath(
      new URL("../../../../tiptag-api/package.json", import.meta.url),
    ),
);
const { createRouter } = req("./routes/tagclaw-desktop"),
  { playerApp } = req("./server/game-player");
const express = req("express");
const listen = (app) =>
  new Promise((r) => {
    const s = app.listen(0, "127.0.0.1", () => r(s));
  });
const hash = (b) => createHash("sha256").update(b).digest("hex");
export async function fixtureGamesApi(storage) {
  const builds = new Map(),
    games = new Map(),
    kv = new Map();
  async function db(q, a) {
    if (q.includes("AS account_id,OCTET_LENGTH(artifact)")) {
      const g = games.get(a[0]);
      return g ? [{ account_id: g.authorId, bytes: g.artifact.length }] : [];
    }
    if (q.startsWith("SELECT COUNT(*)") || q.startsWith("SELECT COALESCE(SUM")) return [{ games: games.size, bytes: 0 }];
    if (q.startsWith("SELECT host_key FROM")) return [...builds.values()].filter(b => b.id === a[0] && b.version === a[1]);
    if (q.startsWith("SELECT SHA2(artifact")) {
      const g = games.get(a[0]);
      return g?.authorId === a[1] ? [{ version: hash(g.artifact) }] : [];
    }
    if (q.startsWith("DELETE FROM tagclaw_game_build")) {
      for (const [k, b] of builds) if (b.id === a[0]) builds.delete(k);
      return [];
    }
    if (q.startsWith("DELETE FROM tagclaw_desktop_game")) { games.delete(a[0]); return []; }
    if (q.includes("FROM account"))
      return [{ id: "9", name: "Fixture author" }];
    if (q.startsWith("INSERT INTO tagclaw_game_build")) {
      builds.set(a[0], { id: a[1], version: a[2], artifact: a[3] });
      return [];
    }
    if (q.startsWith("INSERT INTO tagclaw_desktop_game")) {
      games.set(a[0], {
        id: a[0],
        authorId: a[1],
        title: a[2],
        artifact: a[3],
      });
      return [];
    }
    if (q.includes("FROM tagclaw_desktop_game g LEFT JOIN")) {
      const g = games.get(a[0]);
      if (!g) return [];
      const match = [...builds].find(
        ([, b]) => b.id === g.id && b.version === hash(g.artifact),
      );
      return [
        {
          id: g.id,
          authorId: g.authorId,
          title: g.title,
          playKey: match[0],
          version: match[1].version,
        },
      ];
    }
    if (q.startsWith("SELECT 1 FROM tagclaw_game_build"))
      return games.has(builds.get(a[0])?.id) ? [{}] : [];
    if (q.startsWith("SELECT artifact FROM tagclaw_game_build"))
      return [builds.get(a[0])];
    if (q.startsWith("SELECT id,title,updated_at"))
      return [...games.values()].filter(g => !a.length || g.authorId === a[0]).map(({ id, title, authorId }) => ({ id, title, authorId }));
    throw Error("unexpected query");
  }
  const apiApp = express()
    .use(express.json())
    .use(
      "/tagclaw/desktop",
      createRouter({
        db,
        gameTransaction: (task) => task(db),
        redis: {
          set: (k, v) => kv.set(k, v),
          get: (k) => kv.get(k),
          getDel: (k) => {
            const v = kv.get(k);
            kv.delete(k);
            return v;
          },
        },
        ...(storage && { db: storage.db, redis: storage.redis, gameTransaction: storage.gameTransaction }),
        webAuth: (req, res, next) => {
          if (
            req.get("accesstoken") !== "fixture-login" ||
            req.body.twitterId !== "fixture"
          )
            return res.sendStatus(401);
          // Production checkTwitterAuth wraps successful web-auth responses;
          // bearer-session endpoints are not wrapped.
          const json = res.json.bind(res);
          res.json = (data) => json({ success: true, data });
          next();
        },
        gamesEnabled: true,
      }),
    );
  const api = await listen(apiApp),
    base = "http://127.0.0.1:" + api.address().port + "/tagclaw/desktop";
  return { api, base, db: storage?.db || db, games };
}
export async function distributionE2E(project, v1, v2, updatedScore = 43) {
  const { api, base, db } = await fixtureGamesApi();
  const proxy = express(),
    server = await listen(proxy);
  let browser, web;
  try {
    web = await createServer({
      configFile: false,
      root,
      resolve: { dedupe: ["vue", "vue-router"] },
      optimizeDeps: { entries: ["apps/desktop/tests/game-detail-entry.mjs"] },
      plugins: [
        vue(),
        {
          name: "detail-fixture",
          configureServer(vite) {
            vite.middlewares.use((req, res, next) => {
              if (!req.url?.startsWith("/bsc/games/")) return next();
              res.setHeader("Content-Type", "text/html");
              res.end(
                '<div id="app"></div><script type="module" src="/apps/desktop/tests/game-detail-entry.mjs"></script>',
              );
            });
          },
        },
      ],
      define: {
        "import.meta.env.VITE_TAGCLAW_GAME_PLAYER_DOMAIN": JSON.stringify(
          "localhost:" + server.address().port,
        ),
      },
      server: { port: 0, host: "127.0.0.1", hmr: false },
      logLevel: "error",
    });
    await web.listen();
    const origin = "http://127.0.0.1:" + web.httpServer.address().port;
    proxy.use(playerApp({ domain: "localhost", db, frameOrigin: origin }));
    async function json(path, data, headers = {}) {
      const r = await fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(data),
      });
      assert.equal(r.status, 200);
      return r.json();
    }
    const verifier = "1".repeat(64),
      {
        data: { code },
      } = await json(
        "/code",
        { twitterId: "fixture", challenge: hash(verifier) },
        { accesstoken: "fixture-login" },
      ),
      { token } = await json("/exchange", { code, verifier });
    async function publish(bytes) {
      const r = await fetch(base + "/games/" + project, {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/zip",
          "x-game-title": "Studio smoke",
        },
        body: bytes,
      });
      const reply = await r.json();
      assert.equal(r.status, 201, JSON.stringify(reply));
      return reply;
    }
    const a = await publish(v1);
    browser = await chromium.launch({
      channel: "chrome",
      headless: true,
      args: ["--no-proxy-server"],
    });
    const ctx = await browser.newContext();
    await ctx.route(
      "https://bsc-api.tagai.fun/tagclaw/desktop/games/**",
      async (route) => {
        assert.equal(route.request().headers().authorization, undefined);
        const r = await fetch(base + "/games/" + a.id);
        await route.fulfill({
          json: await r.json(),
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      },
    );
    const page = await ctx.newPage(),
      url = origin + "/bsc/games/" + a.id;
    async function play(p, score) {
      const game = p.frameLocator("iframe");
      await game.getByRole("button", { name: "Studio smoke" }).click();
      await game
        .getByRole("button", { name: String(score), exact: true })
        .waitFor();
    }
    await page.goto(url);
    await page.getByRole("button", { name: "开始试玩" }).click();
    await play(page, 42);
    const b = await publish(v2);
    assert.equal(b.id, a.id);
    assert.notEqual(a.playKey, b.playKey);
    const old = page.frames().find((f) => f.url().includes(a.playKey));
    assert.ok(old);
    await old.goto(old.url());
    await play(page, 42);
    await page.reload();
    await page.getByRole("button", { name: "开始试玩" }).click();
    await play(page, updatedScore);
    console.log(
      "IDE→TagAI→anonymous browser: two multi-file releases; stable share URL; pinned old build 42, updated build " +
        updatedScore +
        ".",
    );
  } finally {
    await browser?.close();
    await web?.close();
    api.closeAllConnections();
    server.closeAllConnections();
    await Promise.all([api, server].map((s) => new Promise((r) => s.close(r))));
  }
}
