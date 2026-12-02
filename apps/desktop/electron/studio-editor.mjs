import { execFile } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { discoverCodex } from "../runtime/codex-runtime.mjs";

const exec = promisify(execFile);

async function initializeSetting(file, settings) {
  try {
    await writeFile(file, JSON.stringify(settings), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}

export async function openStudioEditor(app, useCodex) {
  const bundle = app.isPackaged
    ? path.join(process.resourcesPath, "studio/OhMyGame.app")
    : path.join(
        app.getAppPath(),
        ".local/studio-runtime/0.0.0-beta.5.12/OhMyGame.app",
      );
  try {
    await access(path.join(bundle, "Contents/MacOS/OhMyGame"));
  } catch {
    throw new Error(
      app.isPackaged
        ? "安装包缺少游戏编辑器，请重新安装。"
        : "请先在 Desktop 工程中运行 npm run studio:prepare。",
    );
  }
  const profile = path.join(app.getPath("userData"), "game-editor");
  const data = path.join(profile, "data");
  await mkdir(data, { recursive: true, mode: 0o700 });
  await initializeSetting(path.join(data, "network-settings.json"), {
    version: 1,
    mode: "auto",
    proxyUrl: "",
    noProxy: "localhost,127.0.0.1,::1",
  });
  if (useCodex) {
    let binaryPath;
    try {
      binaryPath = discoverCodex().cli;
    } catch {
      /* Setup remains available in the editor. */
    }
    if (binaryPath) {
      const settings = {
        version: 2,
        runtimes: {
          "codex-cli": {
            enabled: true,
            binaryPath,
            permissionMode: ":workspace",
            autoContinue: false,
          },
        },
      };
      await initializeSetting(path.join(data, "agent-runtimes.json"), settings);
    }
  }
  await exec("/usr/bin/open", [
    "-n",
    "-a",
    bundle,
    "--args",
    "--user-data-dir=" + profile,
  ]);
}
