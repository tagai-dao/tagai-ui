import {
  cp,
  lstat,
  rename,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const exec = promisify(execFile);
const plugin = fileURLToPath(new URL("./studio-plugin", import.meta.url));
export const caravanFolder = fileURLToPath(
  new URL("./caravan", import.meta.url),
);
const excluded = new Set([
  ".git",
  ".godot",
  ".ohmygame",
  ".wrangler",
  ".DS_Store",
  "node_modules",
  "export_credentials.cfg",
]);
export async function inspectProject(folder) {
  let config;
  try {
    config = await readFile(path.join(folder, "project.godot"), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (!(await lstat(path.join(folder, "index.html"))).isFile())
      throw new Error("缺少网页游戏入口 index.html");
    return {
      name: folder === caravanFolder ? "商队集市" : path.basename(folder),
      version: "",
      scene: "index.html",
      engine: "web",
    };
  }
  const field = (key) =>
    config
      .split(/\r?\n/)
      .find((line) => line.startsWith(key + '="'))
      ?.slice(key.length + 2, -1);
  if (!/^config_version=5\s*$/m.test(config))
    throw new Error("请选择包含 Godot 4 project.godot 的工程目录。");
  return {
    name: field("config/name") || path.basename(folder),
    version: field("config/version") || "",
    engine: "godot",
    scene: field("run/main_scene") || "",
  };
}

// Build a fresh archive outside the source tree, including uncommitted game edits.
export async function exportStudioProject(folder, destination, edit) {
  const source = await realpath(folder);
  const output = path.join(
    await realpath(path.dirname(destination)),
    path.basename(destination),
  );
  if (
    !output.toLowerCase().endsWith(".zip") ||
    output.startsWith(source + path.sep)
  )
    throw new Error("请将 ZIP 保存到工程目录以外。");
  const info = await inspectProject(source);
  const stage = await mkdtemp(path.join(tmpdir(), "tagclaw-studio-"));
  try {
    const workspace = path.join(stage, "workspace");
    await cp(folder, workspace, {
      recursive: true,
      filter: async (file) => {
        const base = path.basename(file);
        const stat = await lstat(file);
        return (
          (stat.isDirectory() || stat.isFile()) &&
          !excluded.has(base) &&
          !base.startsWith(".env")
        );
      },
    });
    if (edit) {
      const { applyStudioEdit } = await import("./studio-edit.mjs");
      await applyStudioEdit(workspace, edit);
    }
    await cp(
      plugin,
      path.join(workspace, ".ohmygame/plugins/tagclaw/community"),
      {
        recursive: true,
      },
    );
    await writeFile(
      path.join(workspace, "ohmygame.json"),
      JSON.stringify({
        type: info.engine === "godot" ? "ohmygame/godot:godot-game" : "general",
        plugins: {
          ...(info.engine === "godot" ? { "ohmygame/godot": "1.0.3" } : {}),
          "tagclaw/community": true,
        },
      }),
    );
    await writeFile(
      path.join(workspace, ".ohmygame/settings.json"),
      JSON.stringify({
        version: 1,
        name: info.name,
        ...(info.engine === "web" ? { kind: "web-game" } : {}),
      }),
    );
    const archive = path.join(stage, "project.zip");
    await exec("/usr/bin/zip", ["-q", "-1", "-r", archive, "."], {
      cwd: workspace,
    });
    // Copy via a sibling temporary file so a failed copy cannot corrupt an earlier export.
    const staging = await mkdtemp(
      path.join(path.dirname(destination), ".tagclaw-export-"),
    );
    try {
      const target = path.join(staging, "project.zip");
      await cp(archive, target);
      await rename(target, destination);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    return info;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
