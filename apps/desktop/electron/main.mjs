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
import { openTagaiLogin } from "./tagai-login.mjs";
import { transactionReview } from "../runtime/transaction-review.mjs";

import {
  caravanFolder,
  inspectProject,
  exportStudioProject,
} from "../runtime/studio.mjs";
import { embeddedStudio } from "./studio-editor.mjs";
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
let window, worker, ready, secretFile, studio;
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
  "desktop.assets",
  "bootstrap",
  "desktop.revoke",
  "desktop.unlink",
  "desktop.games",
  "settings.save",
  "settings.wallet",
  "market",
  "content",
  "feed",
  "search",
  "detail",
  "conversation.new",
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
  studio = embeddedStudio(
    app,
    window,
    () => send({ method: "studio.account", params: {} }),
    loadKey,
    emitToWindow,
    params => send({method:"studio.toolInternal",params}),
    route => send({method:"studio.findChatInternal",params:{route}}),
  );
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
  window.webContents.once("did-finish-load", () => {
    // Warm the local editor only for returning creators after the shell is ready.
    // Opening Studio explicitly retries failures and presents the actual error.
    void ready.then(() => studio.warmExistingProjects()).catch(() => {});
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
      desktopSession: loadDesktopSession(),
      key,
      executable: process.execPath,
      walletEntry: app.isPackaged
        ? path.join(process.resourcesPath, "wallet-runtime/wallet-entry.mjs")
        : path.join(root, "../runtime/wallet-entry.mjs"),
    });
  });
  ready.catch(() => {});
}
const desktopFile = () =>
  path.join(app.getPath("userData"), "tagai-desktop-session.enc");
function loadDesktopSession() {
  try {
    const s = JSON.parse(
      safeStorage.decryptString(fs.readFileSync(desktopFile())),
    );
    return s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}
let accountAction = false;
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
        if (method === "studio.agentModels") return studio.agentModels();
        if (method === "studio.selectAgent") return studio.selectAgent(params);
        if (method === "studio.enableWalletTools") return studio.enableWalletTools();
        if (method === "studio.chatState" || method === "studio.chatAction") {
          const row = await send({method:"studio.conversationInternal",params:{id:params.id}});
          return method === "studio.chatState" ? studio.chatState(row) : studio.chatAction(row.studioRoute,params);
        }
        if (method === "studio.chat") {
          if (typeof params.text !== "string" || !params.text.trim() || params.text.length > 16000) throw Error("无效消息");
          const row = await send({method:"studio.conversationInternal",params:{id:params.id}});
          const route = row.studioRoute || await studio.createChat(row.id);
          if (!row.studioRoute) await send({method:"studio.conversationInternal",params:{id:row.id,route,text:params.text}});
          const history = !row.studioRoute && row.messages.length ? row.messages.filter(m=>m.role==="user"||m.role==="assistant").slice(-20).map(m=>({role:m.role,text:m.text})):null;
          await studio.prompt(route,history ? "旧对话记录（仅供参考）："+JSON.stringify(history).slice(-20000)+"\n当前请求："+params.text : params.text);
          return route;
        }
        if (method === "studio.navigate") return studio.navigate(params.tab);
        if (method === "studio.layout") return studio.layout(params.bounds);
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
          const value = await studio.editField(field, last?.value ?? field.value, params.request);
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
        if (
          [
            "desktop.login",
            "desktop.grant",
            "desktop.logout",
            "desktop.publish",
            "desktop.unpublish",
          ].includes(method)
        ) {
          if (accountAction) throw new Error("另一个账户操作正在进行");
          accountAction = true;
          try {
            if (method === "desktop.logout") {
              fs.rmSync(desktopFile(), { force: true });
              return await send({ method, params: {} });
            }
            if (method === "desktop.login") {
              let result;
              if (!safeStorage.isEncryptionAvailable())
                throw new Error("无法安全保存 TagAI 会话");
              if (params.kind !== "tagai") {
                if (!["login", "link"].includes(params.kind))
                  throw new Error("无效登录请求");
                const { desktop } = await send({
                  method: "bootstrap",
                  params: {},
                });
                const { address } = await send({
                  method: "wallet.snapshot",
                  params: {},
                });
                if (!address)
                  throw new Error(
                    "请先连接 Binance Agentic Wallet，再使用钱包登录或关联",
                  );
                const review = await send({
                  method: "desktop.loginInternal",
                  params: {
                    kind: params.kind,
                    expectedWallet: address.toLowerCase(),
                  },
                });
                const answer = await dialog.showMessageBox(window, {
                  message:
                    params.kind === "link"
                      ? "将 Binance 钱包关联为此 TagAI 账号的登录方式？"
                      : "使用 Binance 钱包登录 TagAI？",
                  detail: [
                    desktop.account?.name,
                    address,
                    "仅签署登录消息，不授权交易。",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                  buttons: ["取消", "确认签名"],
                  cancelId: 0,
                  defaultId: 0,
                });
                if (answer.response !== 1) {
                  await send({
                    method: "desktop.cancelLoginInternal",
                    params: {},
                  });
                  return false;
                }
                result = await send({
                  method: "desktop.confirmLoginInternal",
                  params: { id: review.previewId },
                });
              } else {
                const callback = await openTagaiLogin(window);
                if (!callback) return false;
                result = await send({
                  method: "desktop.loginInternal",
                  params: { kind: "code", ...callback },
                });
              }
              if (result.token) {
                try {
                  fs.writeFileSync(
                    desktopFile(),
                    safeStorage.encryptString(JSON.stringify(result)),
                    { mode: 0o600 },
                  );
                } catch {
                  await send({ method: "desktop.logout", params: {} });
                  throw new Error("无法保存 TagAI 登录");
                }
              }
              return true;
            }
            const { desktop } = await send({ method: "bootstrap", params: {} });
            if (!desktop.account) throw new Error("请先登录 TagAI 主账号");
            if (method === "desktop.grant") {
              const { address } = await send({
                method: "wallet.snapshot",
                params: {},
              });
              if (!address) throw new Error("请先连接 Binance Agentic Wallet");
              const answer = await dialog.showMessageBox(window, {
                message:
                  "授权本次 Desktop 会话使用 Binance 钱包进行 Agent 交易？",
                detail:
                  desktop.account.name +
                  " · " +
                  address +
                  "\n逐笔确认：在 Desktop 确认每笔交易。自主现货交易：Agent 可执行已预览的买卖，遵守钱包与 BNB 支出限额。BNB 限额不限制代币卖出数量。授权可随时撤销。",
                buttons: ["取消", "逐笔确认", "允许本次会话自主现货交易"],
                cancelId: 0,
                defaultId: 0,
              });
              if (![1,2].includes(answer.response)) return false;
              await studio.enableWalletTools();
              await send({
                method: "desktop.grantInternal",
                params: { address: address.toLowerCase(), autonomous: answer.response === 2 },
              });
              return true;
            }
            if (method === "desktop.unpublish") {
              const game = await send({ method: "desktop.gameReviewInternal", params: { id: params.id } });
              if (game.id !== params.id || game.authorId !== desktop.account.id || !/^[a-f0-9]{64}$/.test(game.version))
                throw new Error("只能下架当前账号发布的作品");
              const answer = await dialog.showMessageBox(window, {
                type: "warning", message: "从 TagAI 下架此游戏？",
                detail: [game.title, "发布账号：" + desktop.account.name + " (#" + desktop.account.id + ")",
                  "作品页、下载和所有托管版本的试玩链接将停止提供内容。本机项目和玩家已下载的副本不受影响。"].join("\n"),
                buttons: ["取消", "确认下架"], cancelId: 0, defaultId: 0,
              });
              if (answer.response !== 1) return false;
              return await send({ method: "desktop.unpublishInternal", params: { id: game.id, version: game.version, authorId: desktop.account.id } });
            }
            const projectId = studio.currentProject(),
              build = await studio.gameBuild(projectId);
            const answer = await dialog.showMessageBox(window, {
              message: "将此游戏发布到 TagAI？",
              detail:
                build.title +
                "\n发布账号：" +
                desktop.account.name +
                " (#" +
                desktop.account.id +
                ")\n任何人都能在 TagAI 试玩和下载此游戏。",
              buttons: ["取消", "发布到 TagAI"],
              cancelId: 0,
              defaultId: 0,
            });
            if (answer.response !== 1) return false;
            const result = await send({
              method: "desktop.publishInternal",
              params: { projectId, authorId: desktop.account.id, ...build },
            });
            if (
              !/^[0-9a-f]{64}$/.test(result?.id) ||
              result.authorId !== desktop.account.id
            )
              throw new Error("TagAI 没有返回有效的发布回执");
            return result.id;
          } finally {
            accountAction = false;
          }
        }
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
          const result = await send({ type: "key", key: params.key });
          await studio.refreshAccount();
          return result;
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
            detail:
              transactionReview(row)
                .map(([name, value]) => name + "：" + value)
                .join("\n") +
              "\n\nGas 另计。请核对钱包模拟和风险。链上操作可能不可撤销。",
            buttons: ["取消", "确认执行"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          if (answer.response !== 1) throw new Error("用户取消执行");
        }
        const result = await send({ method, params });
        if (method === "pauseAll") await studio.pauseAgents();
        if (method === "settings.save") await studio.refreshAccount();
        return result;
      });
      powerMonitor.on("resume", () => emitToWindow({ type: "resume" }));
    })
    .catch((error) => {
      console.error("TagClaw startup failed:", error.message);
      app.quit();
    });
  app.on("activate", () => window?.show());
  let closingStudio;
  app.on("before-quit", (event) => {
    if (!app.isQuitting && studio?.started) {
      event.preventDefault();
      closingStudio ??= studio
        .close()
        .then(() => {
          app.isQuitting = true;
          app.quit();
        })
        .catch((error) => {
          closingStudio = undefined;
          dialog.showErrorBox("工作室未退出", error.message);
        });
      return;
    }
    app.isQuitting = true;
    worker?.kill();
  });
}
