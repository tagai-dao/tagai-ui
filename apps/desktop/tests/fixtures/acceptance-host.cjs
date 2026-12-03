// Test entry point only. Never shipped in the desktop distribution.
const { app, utilityProcess } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
app.setAppPath(path.resolve(__dirname, "../.."));
const start = utilityProcess.fork.bind(utilityProcess);
utilityProcess.fork = (entry, ...args) =>
  start(
    entry === path.join(app.getAppPath(), "runtime/worker.mjs")
      ? path.join(__dirname, "acceptance-worker.mjs")
      : entry,
    ...args,
  );
import(pathToFileURL(path.join(app.getAppPath(), "electron/main.mjs")));
