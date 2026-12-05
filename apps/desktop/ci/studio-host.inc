// Executed in the Electron main process. IPC belongs to this view, not ipcMain.
export async function mountStudio({
  mainWindow,
  owner,
  profile,
  resources,
  page,
  trusted,
  account,
  reveal,
}) {
  const moduleDirectory = path.join(resources, "app.asar/dist/desktop");
  const wc = mainWindow.webContents;
  const logDirectory = path.join(profile, "logs");
  const redact = createLogRedactor();
  const mainLog = new RotatingLogFile({
    directory: logDirectory,
    name: "main",
    redact,
  });
  const daemonLog = new RotatingLogFile({
    directory: logDirectory,
    name: "daemon",
    redact,
  });
  const dataDirectory = path.join(profile, "data");
  const rendererPage = (name) =>
    pathToFileURL(path.join(moduleDirectory, "../renderer", name)).href;
  let menuLabels = {},
    quitting = false,
    gameSignIn,
    daemon,
    blocker;
  const oauth = new OAuthCallbackFlow(() => wc.send("ohmygame:auth-callback"));
  const handle = (channel, listener) =>
    wc.ipc.handle(channel, (event, ...args) => {
      if (!trusted(event)) throw new Error("Untrusted studio frame");
      return listener(event, ...args);
    });
  const readUsageData = () => false; // No upstream telemetry or independent app updater.
  const updateUsageData = () => false;
  let notificationTarget,
    unread = 0,
    waiting = 0;
  const notificationPermission = new NotificationPermission({
    platform: process.platform,
    packaged: app.isPackaged,
    openExternal: (url) => shell.openExternal(url),
    log: (message) => mainLog.line(message),
  });
  const agentNotifications = new AgentNotifications({
    notices: async (after) => {
      const { url, token } = daemon.runtime;
      const response = await fetch(url + "/agent-notices?after=" + after, {
        headers: { authorization: "Bearer " + token },
        signal: AbortSignal.timeout(5000),
      });
      return response.ok ? response.json() : undefined;
    },
    focused: () => mainWindow.isVisible() && wc.isFocused(),
    permission: () => notificationPermission.status(),
    show: (options, click) => {
      if (!Notification.isSupported()) return;
      const notice = new Notification(options);
      notice.on("click", click);
      notice.show();
      return notice;
    },
    showWaiting: (count) => {
      waiting = count;
      app.setBadgeCount(waiting + unread);
    },
    showUnread: (count) => {
      unread = count;
      app.setBadgeCount(waiting + unread);
    },
    requestAttention: () => app.dock?.bounce("informational"),
    log: (message) => mainLog.line(message),
    open: async (target) => {
      if (await reveal(target)) return; // Desktop conversations never navigate the project editor.
      notificationTarget = target;
      wc.send("ohmygame:notification-target");
    },
  });
  /* UPSTREAM ENGINE */
  /* UPSTREAM OPERATIONS */
  const close = new RendererCloseRequest(
    (id) => wc.send("ohmygame:prepare-close", id),
    (id, error) => wc.send("ohmygame:cancel-close", id, error),
  );
  wc.ipc.on("ohmygame:ready-to-close", (event, id, error) => {
    if (trusted(event)) close.complete(id, error);
  });
  const editorShutdownRefusal = () => daemon.prepareEditorShutdown();
  handle("ohmygame:set-application-menu-labels", (_event, labels) => {
    if (isApplicationMenuLabels(labels)) menuLabels = labels;
  });
  handle("ohmygame:set-appearance", () => {}); // Renderer theme stays local.
  handle("ohmygame:focus-window", () => {
    owner.show();
    wc.focus();
  });
  handle("ohmygame:set-keep-awake", (_event, enabled) => {
    if (enabled === true && blocker === undefined)
      blocker = powerSaveBlocker.start("prevent-app-suspension");
    if (enabled === false && blocker !== undefined) {
      powerSaveBlocker.stop(blocker);
      blocker = undefined;
    }
  });
  wc.on("context-menu", (_event, params) => {
    const items = windowContextMenuTemplate(params, menuLabels, {
      openLink: (url) => void openInBrowser(url),
      copy: (text) => clipboard.writeText(text),
    });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: owner });
  });
  const system = session.fromPartition("studio-system-proxy");
  const environment = await packagedEnvironment();
  // The selected Desktop account, not a terminal's inherited OpenAI key,
  // supplies the managed provider. Do not pass that key to game processes.
  delete environment.OPENAI_API_KEY;
  for (const key of ["OHMYGAME_ACCOUNT_ISSUER","CLOUD_API_URL","PUBLISH_API_URL","OHMYGAME_GAME_SERVICE_URL","MULTIPLAYER_PUBLISH_SERVER_URL"])
    environment[key] = "https://upstream-publishing-disabled.invalid";
  const network = await prepareDesktopNetwork({
    dataDirectory,
    environment,
    resolveProxy: (url) => system.resolveProxy(url),
  });
  await wc.session.setProxy(electronProxyConfig(network.active));
  gameSignIn = gameSignInIssuer(network.environment);
  const externalMcpLauncher = await installExternalMcpLauncher({
    binDirectory: path.join(profile, "bin"),
    executable: process.execPath,
    entry: path.join(moduleDirectory, "external-mcp-main.js"),
    dataDirectory,
    ...(app.isPackaged ? {} : { appPath: app.getAppPath() }),
  });
  const clearMcp = await markExternalMcpApp(dataDirectory);
  daemon = new DaemonSupervisor({
    daemonEntry: path.join(moduleDirectory, "../daemon/server.js"),
    dataDirectory,
    token: randomBytes(32).toString("base64url"),
    allowedOrigins: ["null"],
    pluginFrameAncestors: ["file:"],
    piAgentDirectory: path.join(profile, "pi-agent"),
    pluginUiDirectory: path.join(resources, "plugin-ui"),
    bundledPluginsDirectory: path.join(path.dirname(fileURLToPath(import.meta.url)), "tagclaw-plugins"),
    preinstalledPluginsDirectory: path.join(resources, "preinstalled-plugins"),
    examplesDirectory: path.join(resources, "examples"),
    externalSkillDirectory: path.join(
      resources,
      "integrations/skills/ohmygame-studio",
    ),
    runtimeBin: path.join(resources, "runtime/node/bin"),
    environment: network.environment,
    externalMcpLauncher,
    resolveSystemProxy: () => system.resolveProxy(SYSTEM_PROXY_TARGET),
    logDirectory,
    log: daemonLog,
    healthTimeoutMs: 60000,
    handlePlaytestRequest: (req, signal) => agentPlaytests.request(req, signal),
    handleBrowserRequest: (req, signal) => agentBrowser.request(req, signal),
    onState: (state) => {
      if (state.status !== "ready") {
        webGamePlayers.close();
        agentPlaytests.close();
        gameRecorder.close();
      }
      if (!wc.isDestroyed()) wc.send("ohmygame:runtime-state", state);
    },
  });
  const sync = () => {
    webGamePlayers.synchronize();
    browserViews.synchronize();
  };
  const stop = async () => {
    await account.close();
    quitting = true;
    agentNotifications.stop();
    webGamePlayers.close();
    communityGames.closeAll();
    agentBrowser.close();
    browserViews.dispose();
    agentPlaytests.close();
    gameRecorder.close();
    if (blocker !== undefined) powerSaveBlocker.stop(blocker);
    await Promise.all([daemon.stop(), oauth.cancel()]);
    await clearMcp();
    await Promise.all([mainLog.close(), daemonLog.close()]);
  };
  try {
    await daemon.start();
    await account.refresh(daemon.runtime, true);
    await mountPage(
      mainWindow,
      owner,
      {
        get runtime() {
          return daemon.runtime;
        },
        gameSignInIssuer: gameSignIn,
      },
      page,
    );
    agentNotifications.start();
    return {
      sync,
      async post(route, body, method = "POST") {
        const {url,token}=daemon.runtime;
        const res=await fetch(url+route,{method,redirect:"error",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
        if (!res.ok) throw Error((await res.json().catch(()=>null))?.error || "工作室请求失败 ("+res.status+")");
        return res.status === 204 ? null : res.json();
      },
      async pauseAgents() {
        const {activity} = await this.post("/projects/activity",undefined,"GET");
        for (const {projectId} of activity) {
          const base = "/projects/"+projectId+"/conversations";
          for (const {id} of await this.post(base,undefined,"GET")) {
            const {agent, turns} = await this.post(base+"/"+id,undefined,"GET");
            if (agent.status !== "idle" && turns.length) await this.post(base+"/"+id+"/turns/"+turns.at(-1).id+"/cancel",{});
          }
        }
      },
      async gameBuild(id) {
        if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("无效项目");
        const {url,token} = daemon.runtime, endpoint=url+"/projects/"+id;
        const options = {headers:{authorization:"Bearer "+token},redirect:"error",signal:AbortSignal.timeout(120000)};
        const project = await fetch(endpoint, options);
        if (!project.ok) throw new Error("无法读取当前项目");
        const {name} = await project.json();
        const build = await fetch(endpoint+"/build",{...options,method:"POST"});
        if (!build.ok || !build.headers.get("content-type")?.includes("application/zip"))
          throw new Error("此项目未能导出 Web 游戏包；请检查构建日志");
        const chunks=[]; let size=0;
        for await (const chunk of build.body) {
          size+=chunk.length;
          if(size>4*1024*1024) throw new Error("内测版单个游戏构建包最多 4 MiB");
          chunks.push(chunk);
        }
        return {title:String(name).slice(0,120),bytes:Buffer.concat(chunks)};
      },
      refreshAccount: async () => {
        await account.refresh(daemon.runtime);
        if (!wc.isDestroyed() && wc.getURL().split("#")[0] === page)
          await wc.executeJavaScript('window.dispatchEvent(new Event("ohmygame-models-changed"))');
      },
      stop,
      prepareClose: async () => {
        await close.request();
        const refusal = await editorShutdownRefusal();
        if (refusal) {
          wc.send("ohmygame:cancel-close");
          throw new Error(refusal);
        }
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
