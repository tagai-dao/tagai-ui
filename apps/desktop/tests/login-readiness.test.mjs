import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkLoginReadiness,
  loginEntry,
} from "../electron/login-readiness.mjs";

const html = (body) =>
  new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
const marker = '<meta name="tagai-desktop-login" content="1">';
test("legacy SPA 200 and a marker in body are not a deployed desktop login", async () => {
  for (const body of [
    "<head></head><body>Blinks",
    "<body>" + marker,
    " ".repeat(32768) + marker,
  ]) {
    let count = 0;
    await assert.rejects(
      checkLoginReadiness(async (url) => {
        count++;
        assert.equal(url, loginEntry);
        return html(body);
      }),
      /尚未提供桌面登录页/,
    );
    assert.equal(count, 1);
  }
});
test("public readiness requires the expected page and anonymous JSON auth challenge", async () => {
  let urls = [];
  await checkLoginReadiness(async (url, opts) => {
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.method, "GET");
    assert.ok(opts.signal);
    urls.push(url);
    return url === loginEntry
      ? html("<head>" + marker + "</head>")
      : Response.json({ error: "请登录 TagAI" }, { status: 401 });
  });
  assert.deepEqual(urls, [
    loginEntry,
    "https://bsc-api.tagai.fun/tagclaw/desktop/me",
  ]);
  await assert.rejects(
    checkLoginReadiness(async (url) =>
      url === loginEntry ? html(marker) : html("index"),
    ),
    /会话服务尚未就绪/,
  );
});
test("transport or upstream failures are reported separately from missing deployments", async () => {
  await assert.rejects(
    checkLoginReadiness(async () => {
      throw Error("network");
    }),
    /无法连接 TagAI 登录网页/,
  );
  await assert.rejects(
    checkLoginReadiness(async (url) =>
      url === loginEntry ? html(marker) : new Response(null, { status: 503 }),
    ),
    /无法连接 TagAI 桌面会话服务/,
  );
});
