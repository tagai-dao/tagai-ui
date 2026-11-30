import { Service } from "./service.mjs";
import { configureExecutable } from "./process.mjs";
let service;
const post = (value) => process.parentPort.postMessage(value);
process.parentPort.on("message", async (event) => {
  const message = event.data;
  try {
    if (message.type === "init") {
      configureExecutable(message.executable);
      service = new Service(message.directory, (event) => post({ event }));
      service.key = message.key || "";
      post({ ready: true });
      return;
    }
    if (message.type === "key") {
      service.key = message.key;
      post({ id: message.id, result: true });
      return;
    }
    const result = await service.invoke(message.method, message.params);
    post({ id: message.id, result });
  } catch (error) {
    post({
      id: message.id,
      error: error.message,
      fatal: message.type === "init",
    });
  }
});
