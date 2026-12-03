import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// The IDE's custom-provider SDK needs a bearer. Give it a revocable loopback
// capability, never the Keychain secret (including in game/agent environments).
export async function openModelAccess({ getAccount, getKey, fetcher = fetch }) {
  const token = randomBytes(32).toString("hex");
  const server = createServer(async (req, res) => {
    const reject = (code) => {
      res.writeHead(code);
      res.end();
    };
    if (req.method !== "POST" || req.url !== "/v1/responses")
      return reject(404);
    if (
      req.headers.host !==
        server.address()?.address + ":" + server.address()?.port ||
      req.headers.origin ||
      req.headers.authorization !== "Bearer " + token
    )
      return reject(403);
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        if ((size += chunk.length) > 8 * 1024 * 1024) return reject(413);
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return reject(400);
      }
      const account = await getAccount();
      if (
        account.provider !== "api" ||
        !account.hasKey ||
        !body ||
        body.model !== account.model
      )
        return reject(403);
      if (
        body.tools &&
        (!Array.isArray(body.tools) ||
          body.tools.some((tool) => tool?.type !== "function"))
      )
        return reject(400);
      const key = getKey();
      if (!key) return reject(403);
      const result = await fetcher("https://api.openai.com/v1/responses", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(180000),
        ]),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
        body: JSON.stringify({ ...body, store: false, background: false }),
      });
      if (!result.ok) {
        await result.body?.cancel();
        return reject(result.status);
      }
      res.writeHead(result.status, {
        "content-type":
          result.headers.get("content-type") || "application/json",
        "cache-control": "no-store",
      });
      if (result.body) await pipeline(Readable.fromWeb(result.body), res);
      else res.end();
    } catch {
      if (!res.headersSent && !res.destroyed) reject(502);
      else res.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
    token,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
