import { pathToFileURL } from "node:url";
// Commander treats Electron Node-mode as a packaged GUI by default and drops
// only one argv item. This child is a CLI: explicitly use the Node convention.
const binary = process.argv[2];
process.argv = [process.argv[0], binary, ...process.argv.slice(3)];
process.defaultApp = true;
await import(pathToFileURL(binary).href);
