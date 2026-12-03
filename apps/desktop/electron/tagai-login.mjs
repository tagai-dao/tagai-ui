import { BrowserWindow, session } from "electron";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
const entry = "https://tagai.fun/bsc/desktop-account";
const allowed = new Set([
  "tagai.fun",
  "auth.privy.io",
  "privy.tagai.fun",
  "x.com",
  "twitter.com",
  "api.twitter.com",
  "accounts.google.com",
  "appleid.apple.com",
]);
function isLoginURL(value) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      allowed.has(u.hostname)
    );
  } catch {
    return false;
  }
}
// No Desktop, wallet, or model bridge. Temporary partition is shared only with
// OAuth windows for this attempt; the official TagAI site manages its own login.
export function openTagaiLogin(parent) {
  const verifier = randomBytes(32).toString("hex");
  const challenge = createHash("sha256").update(verifier).digest("hex");
  const ses = session.fromPartition("tagai-login-" + randomUUID());
  ses.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on("will-download", (e) => e.preventDefault());
  const prefs = {
    session: ses,
    sandbox: true,
    nodeIntegration: false,
    contextIsolation: true,
    webviewTag: false,
  };
  const win = new BrowserWindow({
    parent,
    modal: true,
    width: 530,
    height: 740,
    title: "登录 TagAI 主账号 · tagai.fun",
    webPreferences: {
      ...prefs,
      preload: fileURLToPath(
        new URL("./tagai-login-preload.cjs", import.meta.url),
      ),
    },
  });
  const wc = win.webContents,
    children = new Set();
  function restrict(contents) {
    for (const event of ["will-navigate", "will-redirect"])
      contents.on(event, (e, url, _inPlace, isMainFrame) => {
        if (isMainFrame !== false && !isLoginURL(url)) e.preventDefault();
      });
    contents.setWindowOpenHandler(({ url }) =>
      isLoginURL(url) || url === "about:blank"
        ? {
            action: "allow",
            overrideBrowserWindowOptions: {
              parent: win,
              webPreferences: prefs,
            },
          }
        : { action: "deny" },
    );
    contents.on("did-create-window", (child) => {
      children.add(child);
      child.once("closed", () => children.delete(child));
      restrict(child.webContents);
    });
  }
  restrict(wc);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (value, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const child of children) if (!child.isDestroyed()) child.destroy();
      if (!win.isDestroyed()) win.destroy();
      void ses.clearStorageData().catch(() => {});
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(
      () => finish(null, new Error("TagAI 登录超时，请重试")),
      5 * 60_000,
    );
    const trusted = (e) =>
      e.sender === wc &&
      e.senderFrame === wc.mainFrame &&
      new URL(e.senderFrame.url).origin === "https://tagai.fun" &&
      new URL(e.senderFrame.url).pathname === "/bsc/desktop-account";
    wc.ipc.handle("tagai:login-challenge", (e) => {
      if (!trusted(e)) throw new Error("无效登录来源");
      return challenge;
    });
    wc.ipc.handle("tagai:login-complete", (e, code) => {
      if (
        !trusted(e) ||
        typeof code !== "string" ||
        !/^[a-f0-9]{64}$/.test(code)
      )
        throw new Error("无效登录回调");
      finish({ code, verifier });
    });
    win.once("closed", () => finish(null));
    wc.once("render-process-gone", () =>
      finish(null, new Error("登录窗口已停止")),
    );
    wc.on("page-title-updated", (e) => e.preventDefault());
    wc.on("did-navigate", (_e, url) => {
      if (isLoginURL(url))
        win.setTitle("登录 TagAI 主账号 · " + new URL(url).hostname);
    });
    wc.loadURL(entry).catch(() => {
      if (!settled)
        finish(null, new Error("无法加载 TagAI 登录页，请检查网络后重试"));
    });
  });
}
