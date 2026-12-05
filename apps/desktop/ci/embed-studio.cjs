// Adapt the two desktop composition roots of the pinned Apache-2.0 release.
// All game UI, native feature handlers, navigation guards and project services
// still come from the verified archive. Never import its app-wide bootstrap.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const asar = require("@electron/asar");
const { brandRenderer } = require("./studio-brand.cjs");
const dest = process.argv[2];
fs.cpSync(
  path.join(__dirname, "studio-plugins"),
  path.join(dest, "tagclaw-plugins"),
  { recursive: true },
);
// Use the Desktop tool schemas for both the worker and the editor plugin.
const { execFileSync } = require("node:child_process");
execFileSync(process.execPath, [path.join(__dirname,"studio-wallet-plugin.mjs"), path.join(dest,"tagclaw-plugins/wallet")]);
const resources = "OhMyGame.app/Contents/Resources";
const root = "./" + resources + "/app.asar/dist/desktop/";
// Keep the verified upstream .app intact. Stage its small renderer tree with
// one reviewed change to the Project toolbar's New conversation action.
const archive = path.join(dest, resources, "app.asar");
const projectListAsset = "/dist/renderer/assets/image-preview-CodnPY6n.js";
const listCall = "async function Fj(){return Y(`/projects`)}";
if (asar.extractFile(archive, projectListAsset.slice(1)).toString().split(listCall).length !== 2)
  throw new Error("Review the embedded listProjects adapter for this release");
const shellAsset = "/dist/renderer/assets/project-shell-Bpf59urw.js";
const originalShell = asar.extractFile(archive, shellAsset.slice(1));
const oldCreate = "let e=E.settings.model,t=await Bi(q.id,e&&en(e.provider)?e:void 0)";
if (crypto.createHash("sha256").update(originalShell).digest("hex") !== "68996929469014d4bdbdb82d81d272b449576945b234b1543a2476c940e32556" ||
    originalShell.toString().split(oldCreate).length !== 2)
  throw new Error("Review the project new-conversation adapter for this release");
for (const entry of asar.listPackage(archive).filter(name => name.startsWith("/dist/renderer/"))) {
  const relative = entry.slice(1);
  if (asar.statFile(archive, relative).files) continue;
  const target = path.join(dest, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (entry === projectListAsset) {
    fs.copyFileSync(path.join(__dirname, "studio-project-list.mjs"), path.join(path.dirname(target), "tagclaw-project-list.js"));
    const branded = brandRenderer(relative, asar.extractFile(archive, relative));
    fs.writeFileSync(target, 'import {studioProjects as tagclawStudioProjects} from "./tagclaw-project-list.js";\n' +
      branded.replace(listCall, 'async function Fj(){return tagclawStudioProjects(await Y(`/projects`),window.tagclawChatWorkspaceRoots)}'));
    continue;
  }
  if (relative === "dist/renderer/index.html") {
    // Language changes reload this document. Link the shell theme here so it
    // survives reloads, without applying it to game/recorder preview pages.
    const styles = ["tagclaw-palette.css", "studio-theme.css"];
    for (const style of styles)
      fs.copyFileSync(path.join(__dirname, "../electron", style), path.join(path.dirname(target), style));
    const html = asar.extractFile(archive, relative).toString();
    fs.writeFileSync(target, html.replace("<title>File Edit View Window</title>", "<title>TagClaw</title>")
      .replace("</head>", styles.map(s => '<link rel="stylesheet" href="./' + s + '">').join("\n") + "</head>"));
    continue;
  }
  fs.writeFileSync(target, entry === shellAsset
    ? originalShell.toString().replace(oldCreate, "let t=await Bi(q.id)")
    : brandRenderer(relative, asar.extractFile(archive, relative)));
}
function source(name, digest, extension = "js") {
  const bytes = asar.extractFile(
    path.join(dest, resources, "app.asar"),
    "dist/desktop/" + name + "." + extension,
  );
  if (crypto.createHash("sha256").update(bytes).digest("hex") !== digest)
    throw new Error(
      "Review the embedded studio adapter for this release: " + name,
    );
  return bytes.toString();
}
function part(s, begin, end) {
  const i = s.indexOf(begin),
    j = s.indexOf(end, i + begin.length);
  if (i < 0 || j < i)
    throw new Error("Missing studio adapter boundary: " + begin);
  return s.slice(i, j);
}
function imports(s) {
  return s.replace(
    /from "(\.\.?\/[^"]+)"/g,
    (_, spec) => 'from "' + root + spec + '"',
  );
}
// The upstream renderer feature-detects these optional controls. TagClaw,
// not a nested IDE, owns GPU settings, restarting, and application updates.
const preload = source(
  "preload",
  "66265a05162c7d946a88838d81da7784ce2053fecd9890d2b2ce31fd927a0cbd",
  "cjs",
);
fs.writeFileSync(
  path.join(dest, "embedded-preload.cjs"),
  preload
    .replace(part(preload, "restartApp:", "focusWindow:"), "")
    .replace(
      part(preload, "updates: Object.freeze", "auth: Object.freeze"),
      "",
    ) +
    `
if (process.isMainFrame) {
  const prefix = "--tagclaw-chat-roots=";
  const roots = process.argv.find(arg => arg.startsWith(prefix));
  if (roots) electron_1.contextBridge.exposeInMainWorld("tagclawChatWorkspaceRoots", JSON.parse(roots.slice(prefix.length)));
}
if (process.isMainFrame) window.addEventListener("DOMContentLoaded", () => {
  // A project opens the upstream picker on its recent-model card. Open its
  // own full catalog first; Back still gives access to effort and fast mode.
  document.addEventListener("click", (event) => {
    if (!location.hash.startsWith("#/projects/")) return;
    const trigger = event.target.closest?.(".model-selector-trigger[aria-expanded=false]");
    if (!trigger) return;
    requestAnimationFrame(() => {
      const picker = document.getElementById(trigger.getAttribute("aria-controls"));
      picker?.querySelector("button.model-picker-more")?.click();
    });
  }, true);
  new MutationObserver(() => {
    const close = document.querySelector(".publish-dialog .ui-dialog-close");
    if (!close || !location.hash.startsWith("#/projects/")) return;
    close.click();
    electron_1.ipcRenderer.send("tagclaw:review-game");
  }).observe(document.body, { childList: true, subtree: true });
});
`,
);
const win = source(
  "window",
  "6b6f7af8c2ae1eeb0fd2f1fc41d461e35629a0632303d8757ccad514676acbbe",
);
const windowCode =
  imports(part(win, "import ", "const moduleDirectory")) +
  "export async function mountPage(window, owner, options, rendererTarget) {\n" +
  part(win, "window.webContents.ipc.on(", "    // A hidden window").replace(
    "parent: window",
    "parent: owner",
  ) +
  "await window.webContents.loadURL(rendererTarget);\n}\n" +
  part(win, "function isRendererPage", "export async function waitForRenderer");
fs.writeFileSync(path.join(dest, "embedded-window.mjs"), windowCode);

// Preview downloads need the real native window, not the editor's local bounds.
const player = source(
  "web-game-player",
  "41543906cbea9e09f9cf9fbf4d1a6e84e26337ed809b376af8e43fc69636c0d7",
);
fs.writeFileSync(
  path.join(dest, "embedded-player.mjs"),
  imports(player)
    // On macOS a native child of the editor WebContentsView can run while
    // remaining behind its Chromium surface. Stack the player above the
    // editor in the owner window, preserving editor-relative clipping.
    .replaceAll("game.parent.contentView.removeChildView(game.view)", "(game.parent.nativeOwner ?? game.parent).contentView.removeChildView(game.view)")
    .replace("parent.contentView.addChildView(game.view)", "(parent.nativeOwner ?? parent).contentView.addChildView(game.view)")
    .replace("const [width, height] = parent.getContentSize();", `const [width, height] = parent.getContentSize();
            const offset = parent.nativeOwner ? parent.getContentBounds() : { x: 0, y: 0 };`)
    .replace("game.view.setBounds({ x: 0, y: 0, width, height })", "game.view.setBounds({ x: offset.x, y: offset.y, width, height })")
    .replace("game.view.setBounds({ x, y, width:", "game.view.setBounds({ x: offset.x + x, y: offset.y + y, width:")
    .replace(
      "dialog.showSaveDialogSync(window, options)",
      "dialog.showSaveDialogSync(window.nativeOwner ?? window, options)",
    )
    .replace(
      "new WebContentsView({ webPreferences: { sandbox: true,",
      'new WebContentsView({ webPreferences: { partition: "persist:tagclaw-game-preview", sandbox: true,',
    ),
);

const main = source(
  "main",
  "0537f267c3ba0feb0aa6b10d3f87d193342dfb9afed5583ca77134e23f5de383",
);
const upstreamImports = imports(part(main, "import ", "ignoreBrokenStdio();"))
  .replace(root + "./web-game-player.js", "./embedded-player.mjs")
  .split("\n")
  .filter(
    (line) => !/from "(?:undici\/|.*\/(?:updater|usage-data\.cjs))/.test(line),
  )
  .join("\n");
const setup = fs.readFileSync(path.join(__dirname, "studio-host.inc"), "utf8");
fs.copyFileSync(path.join(__dirname, "studio-clipboard.mjs"), path.join(dest, "studio-clipboard.mjs"));
const operations =
  part(
    main,
    "async function openProjectFile",
    'handle("ohmygame:set-appearance"',
  ) +
  part(
    main,
    'handle("ohmygame:browse-plugin-directory"',
    'handle("ohmygame:update-state"',
  )
    .replaceAll(
      "dialog.showOpenDialog(mainWindow,",
      "dialog.showOpenDialog(owner,",
    )
    .replace("dialog.showSaveDialog(window,", "dialog.showSaveDialog(owner,")
    .replace(
      "!BrowserWindow.fromWebContents(event.sender)",
      "event.sender !== mainWindow.webContents",
    ) +
  part(main, "function captureBounds", "function packagedEsbuildBinary");
const embeddedOperations = operations.replace("clipboardFilePaths(clipboard)", "studioClipboardPaths(clipboard, clipboardFilePaths)").replace(
  part(
    operations,
    'handle("ohmygame:open-auth-url"',
    'handle("ohmygame:take-auth-callback"',
  ),
  'handle("ohmygame:open-auth-url", () => { throw new Error("请在 TagClaw 的账户与设置中登录 TagAI"); });\n',
);
const engine = part(main, "const gameRecorder =", "let quitting = false;");
const env = part(
  main,
  "async function packagedEnvironment",
  "function captureBounds",
).replace("process.resourcesPath", "resources");
const binary = main
  .slice(main.indexOf("function packagedEsbuildBinary"))
  .split("//# sourceMappingURL")[0]
  .replace(
    "createRequire(import.meta.url)",
    'createRequire(path.join(moduleDirectory, "main.js"))',
  );
fs.writeFileSync(
  path.join(dest, "embedded-host.mjs"),
  upstreamImports +
    '\nimport { studioClipboardPaths } from "./studio-clipboard.mjs";\n' +
    '\nimport { mountPage } from "./embedded-window.mjs";\n' +
    setup
      .replace("/* UPSTREAM ENGINE */", () => engine)
      .replace(
        "/* UPSTREAM OPERATIONS */",
        () => embeddedOperations + env + binary,
      ),
);
