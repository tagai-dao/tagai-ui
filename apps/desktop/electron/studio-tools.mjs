import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { tools } from "../runtime/model.mjs";

// Only the bundled native plugin gets the local capability. Never send it to a
// renderer, a model prompt, a project folder, or the child process environment.
export async function startStudioTools(profile, invoke) {
  const key = randomBytes(32).toString("hex");
  const allowed = new Set([...tools.map((tool) => tool.name), "execute_trade"]);
  const server = createServer(async (req, res) => {
    if (
      req.method !== "POST" ||
      req.url !== "/" ||
      req.headers.origin ||
      req.headers.authorization !== "Bearer " + key
    ) {
      res.writeHead(403).end();
      return;
    }
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 65536) throw Error("工具参数过长");
        chunks.push(chunk);
      }
      const { name, input, scope } = JSON.parse(
        Buffer.concat(chunks).toString("utf8"),
      );
      if (
        !allowed.has(name) ||
        typeof scope !== "string" ||
        !scope ||
        scope.length > 2048
      )
        throw Error("无效工作室工具请求");
      const result = await invoke({ name, input, scope });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ result }));
    } catch (error) {
      res
        .writeHead(400, { "content-type": "application/json" })
        .end(JSON.stringify({ error: error.message }));
    }
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const dir = path.join(profile, "data/plugin-store/data/tagclaw/wallet");
  const file = path.join(dir, "desktop.json");
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(
      file,
      JSON.stringify({ url: "http://127.0.0.1:" + server.address().port, key }),
      { mode: 0o600 },
    );
  } catch (error) {
    server.close();
    throw error;
  }
  return async () => {
    server.close();
    server.closeAllConnections();
    await rm(file, { force: true });
  };
}
