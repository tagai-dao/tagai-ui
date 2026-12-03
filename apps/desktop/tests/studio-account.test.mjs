import test from "node:test";
import assert from "node:assert/strict";
import { openModelAccess } from "../electron/studio-model-access.mjs";

test("Studio's temporary bearer only permits the current Desktop model, never wallet or arbitrary upstream requests", async () => {
  let account = { provider: "api", hasKey: true, model: "selected" };
  let calls = 0;
  const relay = await openModelAccess({
    getAccount: async () => account,
    getKey: () => "host-only-test-key",
    fetcher: async (url, options) => {
      calls++;
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(options.redirect, "error");
      assert.deepEqual(options.headers, {
        "Content-Type": "application/json",
        Authorization: "Bearer host-only-test-key",
      });
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.equal(body.background, false);
      return new Response("data: done\n\n", {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  const request = (params = {}, headers = {}, route = "/responses") =>
    fetch(relay.baseUrl + route, {
      method: "POST",
      headers: { authorization: "Bearer " + relay.token, ...headers },
      body: JSON.stringify({ model: "selected", input: "test", ...params }),
    });
  try {
    assert.notEqual(relay.token, "host-only-test-key");
    assert.equal(
      (await request({}, { authorization: "Bearer wrong" })).status,
      403,
    );
    assert.equal(
      (await request({}, { Origin: "https://example.org" })).status,
      403,
    );
    assert.equal((await request({ model: "another" })).status, 403);
    assert.equal(
      (await request({ tools: [{ type: "web_search" }] })).status,
      400,
    );
    assert.equal((await request({}, {}, "/wallet")).status, 404);
    assert.equal(calls, 0);
    const result = await request({
      stream: true,
      store: true,
      background: true,
    });
    assert.equal(result.status, 200);
    assert.equal(await result.text(), "data: done\n\n");
    account = { ...account, hasKey: false };
    assert.equal((await request()).status, 403);
    account = { ...account, provider: "codex", hasKey: true };
    assert.equal((await request()).status, 403);
    assert.equal(calls, 1);
  } finally {
    await relay.close();
  }
  await assert.rejects(request());
});
