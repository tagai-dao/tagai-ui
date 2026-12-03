import { _electron } from "playwright";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const dir = await mkdtemp(path.join(tmpdir(), "tagclaw-primary-login-"));
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)("electron"),
  args: [".", "--user-data-dir=" + dir],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "" },
});
try {
  const page = await app.firstWindow();
  // Exercise the production window, sender checks, sandbox and cancel path.
  // Intercept only its ephemeral session; do not submit a real identity.
  await app.evaluate(({ app }) => {
    app.on("session-created", (s) =>
      s.protocol.handle(
        "https",
        () =>
          new Response("<h1>TagAI login fixture</h1>", {
            headers: { "Content-Type": "text/html" },
          }),
      ),
    );
  });
  async function open() {
    const popup = app.waitForEvent("window");
    await page
      .getByRole("button", { name: "登录 TagAI 主账号", exact: true })
      .click();
    const p = await popup;
    await p.getByText("TagAI login fixture").waitFor();
    assert.equal(p.url(), "https://tagai.fun/bsc/desktop-account");
    assert.equal(await p.evaluate(() => typeof window.tagclaw), "undefined");
    return p;
  }
  const p = await open(),
    one = await p.evaluate(() => window.tagclawLogin.challenge());
  assert.match(one, /^[a-f0-9]{64}$/);
  await p.goto("https://tagai.fun/bsc/profile");
  assert.equal(
    await p.evaluate(() =>
      window.tagclawLogin.challenge().then(
        () => true,
        () => false,
      ),
    ),
    false,
  );
  await p.close();
  const next = await open();
  assert.notEqual(
    await next.evaluate(() => window.tagclawLogin.challenge()),
    one,
  );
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
