import { _electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const dir = await mkdtemp(path.join(tmpdir(), "tagclaw-primary-login-"));
const app = await _electron.launch({
  executablePath: process.env.TAGCLAW_EXECUTABLE || createRequire(import.meta.url)("electron"),
  args: [".", "--user-data-dir=" + dir],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await app.firstWindow();
  // Exercise the production window, sender checks, sandbox and cancel path.
  // Intercept only its ephemeral session; do not submit a real identity.
  await app.evaluate(({ app }) => {
    let attempt = 0;
    app.on("session-created", (s) =>
      {const index = ++attempt;
      s.protocol.handle(
        "https",
        (req) => {
          if (new URL(req.url).pathname === "/tagclaw/desktop/me")
            return index === 2 ? new Response("Not deployed", {status:404}) : Response.json({error:"请登录 TagAI"}, {status:401});
          return new Response(index === 1 ? "<h1>Unable to load Blinks. Please retry.</h1>" :
            '<meta name="tagai-desktop-login" content="1"><h1>TagAI login fixture</h1><script>if(location.pathname.endsWith("/account/login"))window.tagclawLogin.challenge()</script>', {
            headers: { "Content-Type": "text/html" },
          }); },
      )},
    );
  });
  await page.getByRole("button", {name:"登录 TagAI 主账号",exact:true}).click();
  await page.getByText("TagAI 官网尚未提供桌面登录页，暂时无法登录。请在网页版本上线后重试。",{exact:true}).waitFor({timeout:10000});
  await page.getByRole("button", {name:"登录 TagAI 主账号",exact:true}).click();
  await page.getByText("TagAI 桌面会话服务尚未就绪，暂时无法登录。请在服务上线后重试。",{exact:true}).waitFor({timeout:10000});
  assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().filter(w => w.isVisible() && w.isModal()).length),0);
  async function open() {
    const popup = app.waitForEvent("window");
    await page
      .getByRole("button", { name: "登录 TagAI 主账号", exact: true })
      .click();
    const p = await popup;
    await p.getByText("TagAI login fixture").waitFor();
    assert.equal(p.url(), "https://tagai.fun/bsc/account/login");
    assert.equal(await p.evaluate(() => typeof window.tagclaw), "undefined");
    return p;
  }
  const p = await open(),
    one = await p.evaluate(() => window.tagclawLogin.challenge());
  assert.match(one, /^[a-f0-9]{64}$/);
  const closed = p.waitForEvent("close");
  await p.evaluate(() => history.replaceState(null, "", "/bsc/commerce/desktop-account")).catch(() => {});
  await closed;
  const next = await open();
  assert.notEqual(
    await next.evaluate(() => window.tagclawLogin.challenge()),
    one,
  );
  await next.goto("https://tagai.fun/?privy_oauth_provider=twitter&privy_oauth_state=test&privy_oauth_code=test");
  await next.evaluate(() => history.replaceState({}, "", "/"));
  await next.evaluate(() => history.replaceState({}, "", "/bsc/callback"));
  // A legitimate intermediate page still cannot issue a desktop credential.
  await assert.rejects(next.evaluate(() => window.tagclawLogin.complete("a".repeat(64))), /无效登录回调/);
  await next.goto("https://tagai.fun/bsc/account/login");
  assert.match(await next.evaluate(() => window.tagclawLogin.challenge()), /^[a-f0-9]{64}$/);
  await next.close();
  assert.equal(await page.locator(".wallet-login:visible").count(), 0);
  assert.equal(
    (await page.evaluate(() => window.tagclaw.invoke("bootstrap"))).desktop
      .account,
    null,
  );
} finally {
  await app.close();
  await rm(dir, { recursive: true, force: true });
}
