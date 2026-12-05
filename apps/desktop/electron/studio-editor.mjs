import { WebContentsView, session } from "electron";
import {
  access,
  mkdir,
  readdir,
  realpath,
  readlink,
  writeFile,
} from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { validateValue } from "../runtime/studio-edit.mjs";
import { startStudioTools } from "./studio-tools.mjs";
import { studioAccount } from "./studio-account.mjs";
import { chatTranscript } from "./chat-transcript.mjs";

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

async function prepare(app) {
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
  // A separately running legacy editor owns its Chromium and project databases.
  let lock;
  try {
    lock = await readlink(path.join(profile, "SingletonLock"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (lock) {
    const match = /^(.*)-(\d+)$/.exec(lock);
    let occupied = true;
    if (match && match[1] === hostname()) {
      try {
        process.kill(Number(match[2]), 0);
      } catch (error) {
        if (error.code === "ESRCH") occupied = false;
      }
    }
    if (occupied)
      throw new Error(
        "另一个编辑器正在使用这个工作室。请先保存项目并退出旧编辑器，再回到 TagClaw 点击重试。",
      );
  }
  const data = path.join(profile, "data");
  await mkdir(data, { recursive: true, mode: 0o700 });
  // Land on the actual home feed. The original setup is still available in
  // editor settings; never overwrite an existing editor user's preference.
  await initializeSetting(path.join(data, "onboarding.json"), {
    version: 1,
    status: "skipped",
    step: "welcome",
  });
  await initializeSetting(path.join(data, "network-settings.json"), {
    version: 1,
    mode: "auto",
    proxyUrl: "",
    noProxy: "localhost,127.0.0.1,::1",
  });
  return { profile, bundle };
}

const routes = new Map(
  Object.entries({
    home: "#/",
    projects: "#/projects",
    community: "#/community/games",
    plugins: "#/plugins",
    settings: "#/settings/general",
    ...Object.fromEntries(["general","appearance","agents","providers","web-search","usage","connections","mcp-server","network"].map(id => ["settings/"+id, "#/settings/"+id])),
  }),
);

export function embeddedStudio(app, owner, getAccount, getKey, notify, invokeTool, findDesktopChat) {
  let view,
    service,
    starting,
    rect,
    revision = 0,
    disposed = false;
  const hide = () => layout(null);
  function layout(bounds) {
    rect = null;
    if (
      bounds &&
      ["x", "y", "width", "height"].every((k) => Number.isFinite(bounds[k]))
    ) {
      const [width, height] = owner.getContentSize();
      const zoom = owner.webContents.getZoomFactor();
      const [x, y, w, h] = ["x", "y", "width", "height"].map((k) =>
        Math.round(bounds[k] * zoom),
      );
      if (x >= 0 && y >= 0 && w > 0 && h > 0 && x < width && y < height)
        rect = {
          x,
          y,
          width: Math.min(width - x, w),
          height: Math.min(height - y, h),
        };
    }
    applyLayout();
  }
  function applyLayout() {
    if (!view) return;
    if (rect) view.setBounds(rect);
    view.setVisible(Boolean(rect && service));
    service?.sync();
  }
  async function start() {
    const { bundle, profile } = await prepare(app);
    const resources = path.join(bundle, "Contents/Resources");
    const page = pathToFileURL(
      path.join(path.dirname(bundle), "dist/renderer/index.html"),
    ).href;
    const { mountStudio } = await import(
      pathToFileURL(path.join(path.dirname(bundle), "embedded-host.mjs")).href
    );
    // Use the original editor profile so existing localStorage, cookies and preferences survive.
    const studioSession = session.fromPath(profile);
    const userData = app.getPath("userData");
    const chatRoots = [...new Set([userData, await realpath(userData)].map(dir => path.join(dir,"chat-workspaces")))];
    view = new WebContentsView({
      webPreferences: {
        session: studioSession,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        additionalArguments: ["--tagclaw-chat-roots="+JSON.stringify(chatRoots)],
        preload: path.join(path.dirname(bundle), "embedded-preload.cjs"),
      },
    });
    const wc = view.webContents;
    owner.contentView.addChildView(view);
    view.setVisible(false);
    const pane = {
      nativeOwner: owner,
      webContents: wc,
      contentView: view,
      isDestroyed: () => wc.isDestroyed(),
      getContentSize: () => [view.getBounds().width, view.getBounds().height],
      getContentBounds: () => view.getBounds(),
      getBounds: () => owner.getBounds(),
      isMinimized: () => owner.isMinimized(),
      isVisible: () => !!rect && owner.isVisible(),
      show: () => owner.show(),
      focus: () => wc.focus(),
    };
    const trusted = (e) =>
      e.sender === wc &&
      e.senderFrame === wc.mainFrame &&
      e.senderFrame.url.split("#")[0] === page;
    wc.ipc.on("tagclaw:review-game", (e) => {
      if (trusted(e)) notify({ type: "studio-review-game" });
    });
    wc.on("did-navigate-in-page", (_event, url, top) => {
      if (top && url.split("#")[0] === page) {
        const tab = new URL(url).hash.split(/[/?]/)[1];
        notify({
          type: "studio-route",
          settingsSection: tab === "settings" ? new URL(url).hash.split(/[/?]/)[2] : undefined,
          accountPage: /^#\/settings\/account(?:[/?]|$)/.test(new URL(url).hash),
          tab: routes.has(tab) ? tab : "home",
          project: /^#\/projects\/[a-f0-9-]{36}(?:[/?]|$)/i.test(
            new URL(url).hash,
          ),
        });
      }
    });
    wc.on("render-process-gone", () => {
      if (!disposed)
        notify({
          type: "studio-crash",
          message: "编辑器界面已停止，请重新进入游戏工作室。",
        });
    });
    try {
      const closeTools = await startStudioTools(profile,invokeTool);
      try { service = await mountStudio({
        mainWindow: pane,
        owner,
        profile,
        resources,
        page,
        trusted,
        account: studioAccount({ profile, getAccount, getKey, notify }),
        reveal: async target => {
          const route = "conversation/"+target.projectId+"/"+target.conversationId;
          const id = await findDesktopChat(route);
          owner.show();
          notify(id ? {type:"desktop-chat-reveal",id} : {type:"studio-reveal"});
          return !!id;
        },
      });
      } catch (error) { await closeTools(); throw error; }
      const stop = service.stop;
      service.stop = async () => {try {await stop();} finally {await closeTools();}};
      return { wc, page };
    } catch (error) {
      await service?.stop();
      service = undefined;
      owner.contentView.removeChildView(view);
      wc.close();
      view = undefined;
      throw error;
    }
  }
  function ensureStarted() {
    return (starting ??= start().catch((error) => {
      starting = undefined;
      throw error;
    }));
  }
  let previousEditorHash;
  const chatRoute = /^conversation\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/i;
  async function chatEndpoint(route) {
    const match = chatRoute.exec(route);
    if (!match) throw Error("无效对话");
    await ensureStarted();
    return "/projects/"+match[1]+"/conversations/"+match[2];
  }
  async function navigate(tab) {
    if ((!routes.has(tab) && tab !== "resume-project" && tab !== "restore-editor" && !chatRoute.test(tab)) || disposed)
      throw new Error("无效工作室页面");
    const id = ++revision;
    if (view?.webContents.isCrashed() && service) {
      const old = view,
        crashed = service;
      service = view = undefined;
      starting = crashed
        .stop()
        .then(() => {
          owner.contentView.removeChildView(old);
          old.webContents.close();
          return start();
        })
        .catch((error) => {
          starting = undefined;
          throw error;
        });
    }
    const { wc, page } = await ensureStarted();
    if (id !== revision || disposed) return;
    if (wc.getURL().split("#")[0] !== page) throw new Error("无效编辑器页面");
    const hash = new URL(wc.getURL()).hash;
    const projectOpen = /^#\/projects\/[a-f0-9-]{36}(?:[/?]|$)/i.test(hash);
    if ((tab === "settings" || tab.startsWith("settings/")) && !hash.startsWith("#/settings/")) previousEditorHash = hash;
    const target = chatRoute.test(tab) ? tab.replace(chatRoute,"#/projects/$1/conversations/$2") :
      tab === "restore-editor" ? previousEditorHash || routes.get("home") :
      tab === "resume-project"
        ? projectOpen
          ? hash
          : routes.get("projects")
        : routes.get(tab);
    if (hash !== target)
      await wc.executeJavaScript("location.hash = " + JSON.stringify(target));
    applyLayout();
    if (rect) wc.focus();
    return /^#\/projects\/[a-f0-9-]{36}(?:[/?]|$)/i.test(target);
  }
  owner.webContents.on("did-start-loading", hide);
  owner.webContents.on("render-process-gone", hide);
  for (const evt of ["show", "hide", "restore", "minimize", "resize"])
    owner.on(evt, () => service?.sync());
  return {
    layout,
    navigate,
    async warmExistingProjects() {
      const directory = path.join(
        app.getPath("userData"),
        "game-editor",
        "data",
        "projects",
      );
      const entries = await readdir(directory, { withFileTypes: true });
      if (
        !disposed &&
        entries.some(
          (entry) => entry.isDirectory() && /^[a-f0-9-]{36}$/i.test(entry.name),
        )
      )
        await ensureStarted();
    },
    async agentModels() {
      await ensureStarted();
      const {models,defaultModel,defaultNativeReasoningLevel} = await service.post("/models?runtimes=1",undefined,"GET");
      return {models,defaultModel,defaultNativeReasoningLevel};
    },
    async selectAgent({provider,id,nativeReasoningLevel}) {
      const {models,defaultModel,defaultNativeReasoningLevel} = await this.agentModels();
      const model = models.find(item => item.provider === provider && item.id === id);
      if (!model) throw Error("此 Agent 模型暂不可用，请刷新列表");
      const config = {model:{provider,id}};
      const levels = model.nativeReasoningLevels ?? [];
      if (nativeReasoningLevel !== undefined && !levels.includes(nativeReasoningLevel))
        throw Error("此模型不支持所选推理档位，请刷新后重试");
      if (levels.length) {
        const saved = defaultModel?.provider === provider && defaultModel.id === id && defaultNativeReasoningLevel;
        config.nativeReasoningLevel = nativeReasoningLevel ?? (levels.includes(saved) ? saved : levels[0]);
      } else {
        const providers = await service.post("/models",undefined,"GET");
        const piLevels = providers.models.find(item => item.provider === provider && item.id === id)?.reasoningLevels;
        if (piLevels?.length) config.reasoningLevel = piLevels.includes("off") ? "off" : piLevels[0];
      }
      await service.post("/models/default", config,"PUT");
      const {wc,page} = await ensureStarted();
      if (!wc.isDestroyed() && wc.getURL().split("#")[0] === page)
        await wc.executeJavaScript('window.dispatchEvent(new Event("ohmygame-models-changed"))');
      return config;
    },
    async pauseAgents() { await service?.pauseAgents(); },
    async enableWalletTools() {
      await ensureStarted();
      await service.post("/plugin-store/tagclaw/wallet/every-project",{on:true},"PUT");
      return true;
    },
    async editField(field, value, request) {
      if (typeof request !== "string" || !request.trim() || request.length > 2000) throw Error("请输入 1–2000 个字符");
      await ensureStarted();
      const folder = path.join(app.getPath("userData"), "draft-workspace");
      await mkdir(folder, {recursive:true});
      const project = await service.post("/projects",{workspacePath:folder,type:"general",name:"TagClaw 草稿"});
      const rule = field.kind === "rates" ? "返回完整基础报价数组，每站一个 1 至 1000 的整数。整组替换时按用户给出的报价个数设置站数，局部修改时保留其他站。" : "返回最多 240 个字符的中文对白。";
      const instruction = "只编辑给定字段，返回 JSON 对象 {value: 新值}，无法执行时返回 {error: 原因}。" + rule + JSON.stringify({kind:field.kind,label:field.label,value,request});
      const {text} = await service.post("/projects/"+project.id+"/canvas/text/generate",{instruction});
      const result = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g,""));
      if(result.error) throw Error(String(result.error));
      return validateValue(field.kind,result.value);
    },
    async createChat(id) {
      await ensureStarted();
      const folder = path.join(app.getPath("userData"), "chat-workspaces", id);
      await mkdir(folder,{recursive:true});
      await initializeSetting(path.join(folder,"ohmygame.json"),{version:1,type:"general"});
      const project = await service.post("/projects",{workspacePath:folder,type:"general",name:"TagClaw Desktop"});
      const chat = await service.post("/projects/"+project.id+"/conversations",{});
      return "conversation/"+project.id+"/"+chat.id;
    },
    async prompt(route,text) {
      const base = await chatEndpoint(route);
      return service.post(base+"/turns",{prompt:text});
    },
    async chatState(row) {
      const base = await chatEndpoint(row.studioRoute);
      const detail = await service.post(base,undefined,"GET");
      return {...chatTranscript(detail, row.messages.length > 0), orderScope: "studio:"+path.join(app.getPath("userData"),"chat-workspaces",row.id)};
    },
    async chatAction(route, {action, requestId, turnId, answers}) {
      const base = await chatEndpoint(route);
      if (action === "cancel" && /^[\w-]{1,100}$/.test(turnId ?? ""))
        return service.post(base+"/turns/"+turnId+"/cancel",{});
      if (typeof requestId !== "string" || !requestId || requestId.length > 512) throw Error("无效的交互请求");
      if (action === "allow" || action === "deny")
        return service.post(base+"/approvals/"+encodeURIComponent(requestId),{decision:action});
      if (action === "answer" || action === "dismiss")
        return service.post(base+"/questionnaire",{requestId,...(action === "dismiss" ? {cancelled:true} : {answers})});
      throw Error("未知对话操作");
    },
    currentProject() {
      const url = view?.webContents.getURL();
      return (
        url &&
        /^#\/projects\/([a-f0-9-]{36})(?:[/?]|$)/i.exec(new URL(url).hash)?.[1]
      );
    },
    gameBuild(id) {
      if (!id || id !== this.currentProject())
        throw new Error("请先打开要发布的游戏项目");
      return service.gameBuild(id);
    },
    async refreshAccount() {
      if (starting) await starting.catch(() => {});
      await service?.refreshAccount();
    },
    get started() {
      return Boolean(starting);
    },
    async close() {
      await starting?.catch(() => {});
      if (service && !view.webContents.isCrashed())
        await service.prepareClose();
      disposed = true;
      await service?.stop();
      if (view && !view.webContents.isDestroyed()) view.webContents.close();
    },
  };
}
