import { readFile } from "node:fs/promises";
import path from "node:path";
export async function activate(context) {
  const manifest = JSON.parse(
    await readFile(
      new URL("./.ohmygame-plugin/plugin.json", import.meta.url),
      "utf8",
    ),
  );
  for (const { name } of manifest.contributes.tools) {
    context.registerTool(name, async (input, call) => {
      const { url, key } = JSON.parse(
        await readFile(path.join(context.dataFolder, "desktop.json"), "utf8"),
      );
      const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: call.signal,
        headers: {
          authorization: "Bearer " + key,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name, input, scope: context.project.folder }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "Desktop 工具暂不可用");
      return JSON.stringify(body.result);
    });
  }
}
