const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("tagclaw", {
  invoke: (method, params = {}) =>
    ipcRenderer.invoke("tagclaw:invoke", method, params),
  subscribe: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on("tagclaw:event", listener);
    return () => ipcRenderer.removeListener("tagclaw:event", listener);
  },
});
