import {
  app,
  BrowserWindow,
  ipcMain,
  safeStorage,
  utilityProcess,
  Notification,
  shell,
  powerMonitor,
  Menu,
  dialog,
  session,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { validateExternalLink } from "./external-links.mjs";

import {
  caravanFolder,
  inspectProject,
  exportStudioProject,
} from "../runtime/studio.mjs";
import { openStudioEditor } from "./studio-editor.mjs";
import { playtest } from "./studio-playtest.mjs";
import { studioField } from "../runtime/studio-edit.mjs";
let studioFolder,
  studioRevision = 0,
  studioHistory = [];
function selectStudio(folder) {
  studioFolder = folder;
  studioRevision++;
  studioHistory = [];
}

const root = path.dirname(fileURLToPath(import.meta.url)),
  pending = new Map();
let window, worker, ready, secretFile;
let workerAlive = false;
function emitToWindow(event) {
  if (!window || window.isDestroyed() || window.webContents.isDestroyed())
    return;
  try {
    window.webContents.send("tagclaw:event", event);
  } catch {
    /* Renderer recovery will read persisted state. */
  }
}
const methods = new Set([
  "bootstrap",
  "settings.save",
  "market",
  "content",
  "feed",
  "search",
  "detail",
  "conversation.new",
  "chat",
  "chat.cancel",
  "wallet.status",
  "wallet.install",
  "wallet.address",
  "wallet.balance",
  "wallet.history",
  "wallet.settings",
  "wallet.signin",
  "wallet.verify",
  "wallet.signout",
  "wallet.snapshot",
  "wallet.cancelLogin",
  "wallet.pause",
  "order.preview",
  "order.execute",
  "order.reconcile",
  "order.attachHash",
  "order.publish",
  "task.create",
  "task.set",
  "pauseAll",
  "skills",
  "protocol.query",
]);
function send(message) {
  return new Promise((resolve, reject) => {
    if (!workerAlive) {
      reject(
        new Error("Agent 运行进程不可用，请重启应用；未决订单不会自动重发。"),
      );
      return;
    }
    const id = randomUUID();
    pending.set(id, { resolve, reject });
    try {
      worker.postMessage({ ...message, id });
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}
function createWindow() {
  window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: "TagClaw",
    backgroundColor: "#111310",
    titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: path.join(root, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  let rendererRecoveries = 0;
  window.webContents.on("render-process-gone", () => {
    if (app.isQuitting) return;
    if (rendererRecoveries++ < 2) window.reload();
    else
      dialog.showErrorBox(
        "界面进程停止",
        "Agent 状态已保留。请退出并重新打开 TagClaw；未决交易不会自动重发。",
      );
  });
  window.loadFile(path.join(root, "../dist/index.html"));
  window.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
}
function loadKey() {
  if (!fs.existsSync(secretFile)) return "";
  if (!safeStorage.isEncryptionAvailable())
    throw new Error("macOS Keychain 不可用，无法读取模型密钥");
  return safeStorage.decryptString(fs.readFileSync(secretFile));
}
function startWorker(key) {
  ready = new Promise((resolve, reject) => {
    worker = utilityProcess.fork(path.join(root, "../runtime/worker.mjs"), [], {
      serviceName: "TagClaw Agent Runtime",
      stdio: "pipe",
    });
    worker.on("message", (message) => {
      if (message.networkRequest) {
        const target = worker;
        void session.defaultSession
          .resolveProxy(
            message.target === "codex"
              ? "https://chatgpt.com"
              : message.target === "protocol"
                ? "https://bsc-dataseed2.binance.org"
                : "https://www.binance.com",
          )
          .then(
            (proxy) =>
              target.postMessage({
                type: "network",
                id: message.networkRequest,
                proxy,
              }),
            () =>
              target.postMessage({
                type: "network",
                id: message.networkRequest,
                error: true,
              }),
          )
          .catch(() => {});
        return;
      }
      if (message.fatal) {
        reject(new Error(message.error));
        return;
      }
      if (message.ready) {
        workerAlive = true;
        resolve();
        return;
      }
      if (message.event) {
        emitToWindow(message.event);
        if (message.event.type === "notification" && Notification.isSupported())
          new Notification({
            title: message.event.title,
            body: message.event.body,
          }).show();
        return;
      }
      const entry = pending.get(message.id);
      if (entry) {
        pending.delete(message.id);
        message.error
          ? entry.reject(new Error(message.error))
          : entry.resolve(message.result);
      }
    });
    worker.stdout?.on("data", () => {});
    worker.stderr?.on("data", () => {});
    worker.on("exit", () => {
      workerAlive = false;
      const error = new Error(
        "Agent 进程已停止，请重启应用；未决订单将在启动后核实，不会自动重发。",
      );
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
      reject(error);
      emitToWindow({
        type: "runtime-error",
        message: error.message,
      });
    });
    worker.postMessage({
      type: "init",
      codexEnabled:
        !app.isPackaged ||
        String(
          JSON.parse(
            fs.readFileSync(
              path.join(app.getAppPath(), "package.json"),
              "utf8",
            ),
          ).tagclawLocalCodex,
        ) === "true",
      directory: app.getPath("userData"),
      key,
      executable: process.execPath,
      walletEntry: app.isPackaged
        ? path.join(process.resourcesPath, "wallet-runtime/wallet-entry.mjs")
        : path.join(root, "../runtime/wallet-entry.mjs"),
    });
  });
  ready.catch(() => {});
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
  });
  app
    .whenReady()
    .then(() => {
      secretFile = path.join(app.getPath("userData"), "model-key.enc");
      fs.mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
      let key = "",
        keyError;
      try {
        key = loadKey();
      } catch {
        keyError =
          "无法读取本机模型密钥。公开市场仍可使用；请检查 macOS Keychain，或在设置中重新配置密钥。";
      }
      startWorker(key);
      createWindow();
      if (keyError)
        window.webContents.once("did-finish-load", () =>
          emitToWindow({ type: "credential-error", message: keyError }),
        );
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "TagClaw",
            submenu: [
              { role: "about" },
              { label: "显示 TagClaw", click: () => window?.show() },
              { type: "separator" },
              { role: "quit" },
            ],
          },
          { role: "editMenu" },
          { role: "viewMenu" },
          { role: "windowMenu" },
        ]),
      );
      ipcMain.handle("tagclaw:invoke", async (event, method, params) => {
        if (
          event.sender !== window?.webContents ||
          event.senderFrame !== window.webContents.mainFrame
        )
          throw new Error("不可信请求来源");
        if (
          typeof method !== "string" ||
          !params ||
          typeof params !== "object" ||
          JSON.stringify(params).length > 100000
        )
          throw new Error("无效请求");
        if (method === "studio.openEditor") {
          const useCodex = await send({
            method: "studio.usesCodex",
            params: {},
          });
          await openStudioEditor(app, useCodex);
          return true;
        }
        if (method === "studio.state") {
          const folder = studioFolder;
          return folder
            ? {
                project: await inspectProject(folder),
                revision: studioHistory.at(-1) ?? null,
              }
            : null;
        }
        if (method === "studio.caravan") {
          const info = await inspectProject(caravanFolder);
          selectStudio(caravanFolder);
          return info;
        }
        if (method === "studio.select") {
          const result = await dialog.showOpenDialog(window, {
            title: "选择 Godot 工程中的 project.godot",
            properties: ["openFile"],
            filters: [{ name: "Godot", extensions: ["godot"] }],
          });
          if (result.canceled) return null;
          if (path.basename(result.filePaths[0]) !== "project.godot")
            throw new Error("请选择 project.godot");
          const folder = path.dirname(result.filePaths[0]);
          const info = await inspectProject(folder);
          selectStudio(folder);
          return info;
        }
        if (method === "studio.playtest")
          return playtest(window, studioFolder, studioHistory.at(-1));
        if (method === "studio.undo") {
          studioRevision++;
          studioHistory.pop();
          return studioHistory.at(-1) || null;
        }
        if (method === "studio.edit") {
          const revision = studioRevision,
            field = await studioField(studioFolder);
          const last = studioHistory.at(-1);
          if (
            last &&
            JSON.stringify(last.original) !== JSON.stringify(field.value)
          )
            throw new Error("源工程已更新，请重新选择");
          await ready;
          const value = await send({
            method: "studio.model",
            params: {
              ...field,
              value: last?.value ?? field.value,
              request: params.request,
            },
          });
          if (revision !== studioRevision)
            throw new Error("工程已切换，请重新提交");
          const edit = { ...field, original: field.value, value };
          studioHistory.push(edit);
          studioRevision++;
          return edit;
        }
        if (method === "studio.export") {
          const folder = studioFolder,
            edit = studioHistory.at(-1);
          if (!folder) throw new Error("请先选择工程");
          const result = await dialog.showSaveDialog(window, {
            defaultPath: "TagClaw-game.zip",
            filters: [{ name: "OhMyGame 工程", extensions: ["zip"] }],
          });
          if (result.canceled) return null;
          await exportStudioProject(folder, result.filePath, edit);
          shell.showItemInFolder(result.filePath);
          return result.filePath;
        }
        if (method === "external.open") {
          return shell.openExternal(validateExternalLink(params.url));
        }
        await ready;
        if (method === "secret.save") {
          if (typeof params.key !== "string" || params.key.length > 1024)
            throw new Error("无效 API Key");
          if (params.key && !safeStorage.isEncryptionAvailable())
            throw new Error("macOS Keychain 不可用，未保存密钥");
          if (params.key)
            fs.writeFileSync(
              secretFile,
              safeStorage.encryptString(params.key),
              { mode: 0o600 },
            );
          else fs.rmSync(secretFile, { force: true });
          return send({ type: "key", key: params.key });
        }
        if (!methods.has(method)) throw new Error("未允许的操作");
        if (method === "bootstrap")
          return {
            ...(await send({ method, params })),
            keyStored: fs.existsSync(secretFile),
          };
        if (method === "wallet.signout") {
          const answer = await dialog.showMessageBox(window, {
            type: "question",
            title: "断开钱包会话",
            message: "断开本机 Binance Agentic Wallet 会话？",
            detail:
              "此操作清除官方 CLI 管理的本机会话，其他共用该会话的 Agent 也可能需要重新登录。不会转移资产或取消已广播交易。",
            buttons: ["取消", "断开会话"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          if (answer.response !== 1) throw new Error("用户取消断开钱包");
        }
        if (method === "order.execute") {
          const state = await send({ method: "bootstrap", params: {} });
          const row = state.orders.find(
            (order) =>
              order.id === params.id &&
              order.status === "PREVIEW" &&
              order.fingerprint === params.fingerprint,
          );
          if (!row) throw new Error("预览无效或已执行");
          const answer = await dialog.showMessageBox(window, {
            type: "warning",
            title: "确认链上操作",
            message: `确认执行 ${row.plan.action}？`,
            detail: `BSC 钱包：${row.from}\n目标合约：${row.payload.transaction.to}\n原始 BNB 金额 (wei)：${row.payload.transaction.value}\n\n请核对应用中的报价、最低获得、滑点、费用、钱包模拟与权限变更。链上操作可能不可撤销。`,
            buttons: ["取消", "确认执行"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          if (answer.response !== 1) throw new Error("用户取消执行");
        }
        return send({ method, params });
      });
      powerMonitor.on("resume", () => emitToWindow({ type: "resume" }));
    })
    .catch((error) => {
      console.error("TagClaw startup failed:", error.message);
      app.quit();
    });
  app.on("activate", () => window?.show());
  app.on("before-quit", () => {
    app.isQuitting = true;
    worker?.kill();
  });
}
