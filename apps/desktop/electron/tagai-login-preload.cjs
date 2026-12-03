const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame && location.origin === "https://tagai.fun")
  contextBridge.exposeInMainWorld(
    "tagclawLogin",
    Object.freeze({
      challenge: () => ipcRenderer.invoke("tagai:login-challenge"),
      complete: (code) => ipcRenderer.invoke("tagai:login-complete", code),
    }),
  );
