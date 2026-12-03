import { accessSync, constants } from "node:fs";
import os from "node:os";
import path from "node:path";

export function discoverCodex({
  env = process.env,
  home = os.homedir(),
  accessible = (value) => accessSync(value, constants.X_OK),
} = {}) {
  const dirs = [
    ...new Set(
      [
        ...(env.PATH || "").split(path.delimiter),
        path.join(home, ".local/bin"),
        path.join(home, ".volta/bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
      ].filter((dir) => path.isAbsolute(dir)),
    ),
  ];
  const candidates = [
    // The desktop subscription's bundled client may expose a newer catalog
    // than a separately installed shell CLI. Keep PATH as the fallback.
    ...["/Applications", path.join(home, "Applications")].flatMap((base) => [
      path.join(
        base,
        "ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
      ),
      path.join(base, "Codex.app/Contents/Resources/codex"),
    ]),
    ...dirs.map((dir) => path.join(dir, "codex")),
  ];
  for (const cli of candidates) {
    try {
      accessible(cli);
      return { cli, dirs };
    } catch {}
  }
  throw new Error(
    "未找到本机 Codex 运行程序。请安装 Codex Desktop 或 Codex CLI；已有 ChatGPT 登录将通过官方接口检查，无需提供 API Key。",
  );
}
