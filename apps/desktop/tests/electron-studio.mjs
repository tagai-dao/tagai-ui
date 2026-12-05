// Run after studio:prepare (development) or set TAGCLAW_EXECUTABLE to a packaged Mac app.
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { _electron } from "playwright";

const dir = await realpath(
  await mkdtemp(path.join(os.tmpdir(), "tagclaw-studio-ui-")),
);
const executable = process.env.TAGCLAW_EXECUTABLE;
const app = await _electron.launch({
  executablePath: executable || createRequire(import.meta.url)("electron"),
  args: [...(executable ? [] : ["."]), "--user-data-dir=" + dir],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await app.firstWindow();
  const paneState = () =>
    app.evaluate(({ BrowserWindow }) => {
      const host = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith("/dist/index.html"),
      );
      const view = host?.contentView.children.find((v) =>
        v.webContents?.getURL().includes("/dist/renderer/index.html"),
      );
      if (!view) return null;
      return {
        visible: view.getVisible(),
        bounds: view.getBounds(),
        id: view.webContents.id,
        windows: BrowserWindow.getAllWindows().length,
        hash: new URL(view.webContents.getURL()).hash,
      };
    });
  async function waitPane(hash) {
    for (let i = 0; i < 350; i++) {
      const error = await page
        .locator(".studio-canvas [role=alert]")
        .textContent({ timeout: 30 })
        .catch(() => null);
      assert.ok(!error, error);
      const state = await paneState();
      if (state?.visible && state.hash === hash) return state;
      await delay(150);
    }
    throw new Error("Studio did not show route " + hash);
  }
  const oldLock = path.join(dir, "game-editor", "SingletonLock");
  await mkdir(path.dirname(oldLock), { recursive: true });
  await symlink(os.hostname() + "-" + process.pid, oldLock);
  await page.getByRole("button", { name: /游戏工作室/ }).click();
  await page.getByText(/请先保存项目并退出旧编辑器/).waitFor();
  await unlink(oldLock);
  await page.getByRole("button", { name: "重试", exact: true }).click();
  const home = await waitPane("#/");
  const editor = app
    .context()
    .pages()
    .find((p) => p.url().includes("/dist/renderer/index.html"));
  assert.ok(editor, "Expected the real IDE renderer");
  editor.on("pageerror", (e) => console.error("Studio page error:", e.message));
  if (process.env.STUDIO_TRACE)
    console.log(
      "INITIAL",
      (await editor.locator("body").innerText()).slice(0, 550),
    );
  await editor.locator(".home-page").first().waitFor({ timeout: 20000 });
  const shellColors = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const rgb = (name) => {
      const chip = document.createElement("span");
      chip.style.color = root.getPropertyValue(name);
      document.body.append(chip);
      const color = getComputedStyle(chip).color;
      chip.remove();
      return color;
    };
    return {
      background: root.backgroundColor,
      text: root.color,
      card: rgb("--card"),
      accent: rgb("--accent"),
    };
  });
  async function assertStudioSurface(selector) {
    assert.deepEqual(
      await editor
        .locator(selector)
        .first()
        .evaluate((el) => {
          const style = getComputedStyle(el);
          return [style.backgroundColor, style.colorScheme];
        }),
      [shellColors.background, "dark"],
    );
  }
  // Stored editor preferences and macOS light mode must not undo host chrome.
  await editor.emulateMedia({ colorScheme: "light" });
  await assertStudioSurface(".page-sheet");
  const card = editor.locator(".new-game-card").first();
  assert.deepEqual(
    await card.evaluate((el) => [
      getComputedStyle(el).backgroundColor,
      getComputedStyle(el).color,
    ]),
    [shellColors.card, shellColors.text],
  );
  await card.focus();
  assert.equal(
    await card.evaluate((el) => getComputedStyle(el).outlineColor),
    shellColors.accent,
  );
  if (process.env.STUDIO_SCREENSHOT)
    await editor.screenshot({ path: process.env.STUDIO_SCREENSHOT });
  if (process.env.STUDIO_TRACE)
    console.log(
      "HOME",
      (await editor.locator("body").innerText()).slice(0, 850),
    );
  assert.equal(home.windows, 1);
  assert.ok(home.bounds.x > 100 && home.bounds.width > 400);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("heading", { name: "TagClaw Desktop 设置" }).waitFor();
  await waitPane("#/settings/general");
  assert.equal(await editor.locator(".settings-nav").isVisible(), false);
  const menu = page.getByRole("navigation", {name:"设置分类"});
  await menu.getByRole("button",{name:"Agent",exact:true}).click();
  await waitPane("#/settings/agents");
  const builtin = editor.getByRole("button", {name: /^(?:打开|Open) TagClaw$/});
  await builtin.waitFor();
  assert.doesNotMatch(await editor.locator("body").innerText(), /OhMyGame/);
  const oldLanguage = await editor.evaluate(() => localStorage.getItem("ohmygame:language"));
  await editor.evaluate(() => localStorage.setItem("ohmygame:language", "en"));
  await editor.reload();
  await editor.getByRole("button", {name:"Open TagClaw",exact:true}).waitFor();
  await editor.evaluate(prev => prev === null ? localStorage.removeItem("ohmygame:language") : localStorage.setItem("ohmygame:language",prev), oldLanguage);
  await editor.reload();
  await builtin.click();
  await editor.getByText("TagClaw", {exact:true}).filter({visible:true}).first().waitFor();
  assert.match(await editor.locator(".brand-logo image").first().getAttribute("href"), /^data:image\/svg\+xml;base64,/);
  await menu.getByRole("button",{name:"Binance Agentic Wallet",exact:true}).click();
  await page.getByLabel("每日 BNB 支出上限").waitFor();
  await menu.getByRole("button",{name:"账户",exact:true}).click();
  const accountPage = page.getByRole("dialog");
  await accountPage.getByText("尚未登录").waitFor();
  assert.equal((await paneState()).visible, false);
  await accountPage.getByRole("button", { name: "关于", exact:true }).click();
  await accountPage.getByRole("heading", {name:"TagClaw Desktop",exact:true}).waitFor();
  await accountPage.getByRole("button", {name:"关闭设置"}).click();
  await waitPane("#/");
  // The fake key only lives in this test's temporary Desktop profile. Query the
  // real IDE model registry, but do not send a prompt or make a paid request.
  async function readDefaultModel() {
    return editor.evaluate(async () => {
      const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
      return (
        await (
          await fetch(daemonUrl + "/models", {
            headers: { authorization: "Bearer " + token },
          })
        ).json()
      ).defaultModel;
    });
  }
  await page.evaluate(() =>
    window.tagclaw.invoke("secret.save", {
      key: "tagclaw-test-not-an-openai-key",
    }),
  );
  const syncError = await page
    .locator(".studio-account-error")
    .allTextContents();
  assert.equal(syncError.length, 0, syncError.join(";"));
  const model = await readDefaultModel();
  assert.equal(model?.id, "gpt-4.1-mini");
  assert.match(model.provider, /^custom-/);
  await page.evaluate(() =>
    window.tagclaw.invoke("settings.save", {
      provider: "api",
      model: "gpt-4o-mini",
      dailyWei: "0",
    }),
  );
  assert.deepEqual(await readDefaultModel(), {
    provider: model.provider,
    id: "gpt-4o-mini",
  });
  await page.evaluate(() => window.tagclaw.invoke("secret.save", { key: "" }));
  assert.notEqual((await readDefaultModel())?.provider, model.provider);
  if (process.env.STUDIO_TEST_CODEX === "1") {
    await page.evaluate(() =>
      window.tagclaw.invoke("settings.save", {
        provider: "codex",
        model: "gpt-4.1-mini",
        dailyWei: "0",
      }),
    );
    assert.deepEqual(
      await page.locator(".studio-account-error").allTextContents(),
      [],
    );
    const actual = await editor.evaluate(async () => {
      const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
      return (
        await (
          await fetch(daemonUrl + "/models?runtimes=1", {
            headers: { authorization: "Bearer " + token },
          })
        ).json()
      ).defaultModel;
    });
    assert.equal(
      actual?.provider,
      "codex-cli",
      "Expected an available model from the real shared subscription",
    );
    await page.evaluate(() =>
      window.tagclaw.invoke("settings.save", {
        provider: "api",
        model: "gpt-4.1-mini",
        dailyWei: "0",
      }),
    );
    const enabled = await editor.evaluate(async () => {
      const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
      return (
        await (
          await fetch(daemonUrl + "/agent-runtimes", {
            headers: { authorization: "Bearer " + token },
          })
        ).json()
      ).find((r) => r.id === "codex-cli")?.enabled;
    });
    assert.equal(enabled, false);
  }
  // Register a tiny offline game in the isolated profile. No account, model
  // calls, CDN template downloads, or writes to a real project are needed.
  const fixture = path.join(dir, "fixture");
  await mkdir(fixture);
  await writeFile(
    path.join(fixture, "index.html"),
    '<button>Studio smoke</button><script type="module" src="./main.js"></script>',
  );
  await writeFile(
    path.join(fixture, "main.js"),
    "document.querySelector('button').onclick=e=>e.target.textContent=42",
  );
  const project = await editor.evaluate(async (workspacePath) => {
    if (window.tagclaw) throw new Error("IDE received wallet privileges");
    const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
    const r = await fetch(daemonUrl + "/projects", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "OhMyGame · Embedded smoke game",
        type: "web-game",
        workspacePath,
      }),
    });
    if (!r.ok) throw new Error("Could not register test project: " + r.status);
    return (await r.json()).id;
  }, fixture);
  const upgradePlugin = await editor.evaluate(async (id) => {
    const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
    const url = daemonUrl + "/projects/" + id + "/plugins";
    const headers = { authorization: "Bearer " + token, "content-type": "application/json" };
    const pluginId = "tagclaw/project-upgrades";
    async function read() {
      const res = await fetch(url, { headers });
      if (!res.ok) throw Error("Could not read project plugins: " + res.status);
      return (await res.json()).plugins.find(p => p.id === pluginId);
    }
    const initial = await read();
    for (const on of [false, true]) {
      const res = await fetch(url + "/" + pluginId, { method: "PUT", headers, body: JSON.stringify({ on }) });
      if (!res.ok) throw Error("Could not toggle upgrade instructions: " + res.status);
      const current = await read();
      if (!current || (current.status === "active") !== on) throw Error("Project opt-out did not take effect");
    }
    return initial;
  }, project);
  assert.equal(upgradePlugin?.status, "active", "Upgrade instructions must activate on an existing game");
  assert.deepEqual(upgradePlugin.capabilities, []);
  const liveAI = process.env.STUDIO_AI_EDIT_E2E === "1";
  let playtestScore = 42;
  const runEdit = async () => {
    const { checkAiEdit } = await import("./studio-ai-edit.mjs");
    playtestScore = await checkAiEdit({ page, editor, project, fixture });
  };
  if (process.env.TAGCLAW_DISTRIBUTION_E2E === "1") {
    const artifact = async () =>
      Buffer.from(
        await editor.evaluate(async (id) => {
          const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
          const r = await fetch(daemonUrl + "/projects/" + id + "/build", {
            method: "POST",
            headers: { authorization: "Bearer " + token },
          });
          if (!r.ok) throw new Error("IDE export failed " + r.status);
          return Array.from(new Uint8Array(await r.arrayBuffer()));
        }, project),
      );
    const v1 = await artifact();
    if (process.env.TAGCLAW_UPSTREAM_PARITY === "1") {
      const { compareUpstream } = await import("./ohmygame-parity.mjs");
      await compareUpstream(v1);
    }
    if (liveAI) await runEdit();
    else
      await writeFile(
        path.join(fixture, "main.js"),
        "document.querySelector('button').onclick=e=>e.target.textContent=43",
      );
    const v2 = await artifact();
    if (!liveAI)
      await writeFile(
        path.join(fixture, "main.js"),
        "document.querySelector('button').onclick=e=>e.target.textContent=42",
      );
    const { distributionE2E } = await import("./game-distribution-e2e.mjs");
    await distributionE2E(project, v1, v2, liveAI ? playtestScore : 43);
  } else if (liveAI) await runEdit();
  for (const [tab, hash] of [
    ["项目", "#/projects"],
    ["社区", "#/community/games"],
    ["插件", "#/plugins"],
  ]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    if (tab === "社区") {
      await page
        .locator(".studio-canvas")
        .getByText(
          /TagAI 游戏社区|TagAI 服务不可用|fetch failed|网络|服务暂不可用/i,
        )
        .first()
        .waitFor({ timeout: 40000 });
      assert.equal((await paneState()).visible, false);
      continue;
    }
    assert.equal((await waitPane(hash)).id, home.id);
    const selector = {
      项目: ".projects-import-region",
      社区: ".community-page",
      插件: ".plugins-page",
    }[tab];
    await editor.locator(selector).first().waitFor();
    await assertStudioSurface(".page-sheet");
    if (tab === "项目") {
      await editor
        .getByText("OhMyGame · Embedded smoke game", { exact: true })
        .filter({ visible: true })
        .first()
        .click();
      await editor.locator(".project-frame").first().waitFor();
      await assertStudioSurface(".project-frame");
      assert.ok(editor.url().includes("/projects/" + project));
      if (process.env.STUDIO_TEST_CLIPBOARD === "1") {
        const { checkStudioClipboard } = await import("./studio-clipboard-ui.mjs");
        await checkStudioClipboard({ app, editor, fixture });
      }
      if (process.env.STUDIO_TEST_CODEX === "1") {
        await page.evaluate(() => window.tagclaw.invoke("settings.save", {
          provider: "codex", model: "gpt-4.1-mini", dailyWei: "0",
        }));
        const catalog = await editor.evaluate(async () => {
          const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
          const res = await fetch(daemonUrl + "/models?runtimes=1", {
            headers: { authorization: "Bearer " + token },
          });
          if (!res.ok) throw Error("Cannot read studio model catalog");
          return res.json();
        });
        const ids = catalog.models.filter(m => m.provider === "codex-cli").map(m => m.id);
        assert.ok(ids.length >= 2, "Model switching needs two subscription models");
        if (ids.includes("gpt-6.2-sol")) assert.equal(catalog.defaultModel.id, "gpt-6.2-sol");
        const trigger = editor.locator(".model-selector-trigger:visible").first();
        await trigger.click();
        const options = editor.locator('.model-picker [role=option][title^="codex-cli/"]');
        await options.first().waitFor();
        assert.deepEqual((await options.evaluateAll(rows => rows.map(r => r.title.slice(10)))).sort(), [...ids].sort());
        const next = editor.locator('.model-picker [role=option][title^="codex-cli/"][aria-checked=false]').first();
        const chosen = (await next.getAttribute("title")).slice(10);
        await next.click();
        await editor.waitForFunction(async (id) => {
          const { daemonUrl, token } = window.ohMyGameDesktop.runtime;
          const path = location.hash.slice(1).split("?")[0];
          const res = await fetch(daemonUrl + path, {headers: {authorization: "Bearer " + token}});
          const model = (await res.json()).settings?.model;
          return model?.provider === "codex-cli" && model.id === id;
        }, chosen, {timeout: 10000, polling: 250});
        console.log("Project model options:", ids.join(", "), "saved:", chosen);
      }
      await page
        .getByRole("button", { name: "发布到 TagAI", exact: true })
        .click();
      await page
        .getByRole("alert")
        .filter({ hasText: "请先登录 TagAI 主账号" })
        .waitFor();
      let played = false;
      for (let i = 0; i < 150 && !played; i++) {
        const start = editor.getByRole("button", {
          name: /启动预览|Start preview/i,
        });
        if ((await start.isVisible()) && (await start.isEnabled()))
          await start.click();
        for (const p of app.context().pages())
          for (const frame of p.frames()) {
            if (!frame.url().startsWith("http://127.0.0.1:")) continue;
            const gameButton = frame.getByRole("button", {
              name: "Studio smoke",
              exact: true,
            });
            if (!(await gameButton.count())) continue;
            assert.equal(
              await frame.evaluate(() =>
                getComputedStyle(document.documentElement).getPropertyValue(
                  "--tc-accent",
                ),
              ),
              "",
            );
            await gameButton.click({ timeout: 3000 });
            await frame
              .getByRole("button", { name: String(playtestScore), exact: true })
              .waitFor();
            played = true;
          }
        if (!played) await delay(150);
      }
      assert.ok(played, "The real embedded game preview must accept input");
      // Playwright can click a live renderer even when its native surface is
      // covered. Check the window stacking and editor-relative placement too.
      const visiblePlayer = await app.evaluate(({ BrowserWindow }) => {
        const children = BrowserWindow.getAllWindows()[0].contentView.children;
        const editorIndex = children.findIndex(v => v.webContents?.getURL().includes("/dist/renderer/index.html"));
        const playerIndex = children.findIndex(v => v.webContents?.getURL().includes("/web-game-host.html"));
        if (editorIndex < 0 || playerIndex <= editorIndex) return false;
        const editor = children[editorIndex].getBounds();
        const player = children[playerIndex].getBounds();
        return children[playerIndex].getVisible() && player.width > 0 && player.height > 0 &&
          player.x >= editor.x && player.y >= editor.y &&
          player.x + player.width <= editor.x + editor.width &&
          player.y + player.height <= editor.y + editor.height;
      });
      assert.ok(visiblePlayer, "Game surface must be visible above the editor and within its bounds");

      await page.getByRole("button", { name: /◌.*对话/ }).click();
      await page.locator(".studio-shell").waitFor({ state: "detached" });
      await page.getByRole("button", { name: /游戏工作室/ }).click();
      await waitPane("#/");
      await editor.locator(".home-page").first().waitFor();
    }
  }
  const submenu = page.getByRole("group", { name: "游戏工作室子菜单" });
  for (const name of ["首页", "游戏工作室"]) {
    await submenu.getByRole("button", { name: "项目", exact: true }).click();
    await waitPane("#/projects");
    const entry = name === "首页" ? submenu.getByRole("button", { name, exact: true }) : page.getByRole("button", { name: /游戏工作室/ });
    await entry.click();
    await waitPane("#/");
    await editor.locator(".home-page").first().waitFor();
    assert.equal(await submenu.getByRole("button", { name: "首页" }).getAttribute("aria-current"), "page");
  }
  await page.getByRole("button", { name: "草稿工具", exact: true }).click();
  await page.getByRole("button", { name: "从商队 Web 模板开始" }).click();
  await page.getByRole("button", { name: "验证当前草稿" }).click();
  await page.getByText(/3 站实测报价 4 \/ 7 \/ 10/).waitFor();
  assert.equal((await paneState()).visible, false);
  await page.getByRole("button", { name: "返回 IDE", exact: true }).click();
  await waitPane("#/");
  await page.getByRole("button", { name: /▤.*市场/ }).click();
  await page.locator(".studio-shell").waitFor({ state: "detached" });
  assert.equal((await paneState()).visible, false);
} finally {
  await app.close();
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 300,
  });
}
