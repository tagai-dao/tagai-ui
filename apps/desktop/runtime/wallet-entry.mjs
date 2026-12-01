import { pathToFileURL } from "node:url";
import { createECDH } from "node:crypto";
import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";
if (process.versions.electron)
  throw new Error("Wallet requires standard Node.js, not Electron");
createECDH("secp256k1").generateKeys();
setGlobalDispatcher(new EnvHttpProxyAgent());
const [binary, ...args] = process.argv.slice(2);
if (binary === "--probe") {
  console.log(
    JSON.stringify({ node: process.versions.node, curve: "secp256k1" }),
  );
} else {
  process.argv = [process.execPath, binary, ...args];
  await import(pathToFileURL(binary).href);
}
