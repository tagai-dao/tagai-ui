import { FetchRequest } from "ethers";
import {
  EnvHttpProxyAgent,
  setGlobalDispatcher,
  fetch as proxyFetch,
} from "undici";
import { fileURLToPath } from "node:url";

setGlobalDispatcher(new EnvHttpProxyAgent());
// ethers' Node HTTP transport ignores proxy environment variables; route RPC through the same dispatcher as public fetch.
FetchRequest.registerGetUrl(async (request, signal) => {
  const controller = new AbortController();
  signal?.addListener(() => controller.abort());
  if (signal?.cancelled) controller.abort();
  const response = await proxyFetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(request.timeout),
    ]),
  });
  const body = new Uint8Array(await response.arrayBuffer());
  if (!response.ok)
    throw new Error(
      `RPC_NETWORK: ${new URL(request.url).hostname} HTTP ${response.status}`,
    );
  try {
    JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new Error(
      `RPC_INVALID_JSON: ${new URL(request.url).hostname} HTTP ${response.status}, ${body.length} bytes`,
    );
  }
  return {
    statusCode: response.status,
    statusMessage: response.statusText,
    headers: Object.fromEntries(response.headers),
    body,
  };
});
const script = fileURLToPath(
  new URL("../vendor/tagclaw/scripts/tagclaw.mjs", import.meta.url),
);
process.argv = [process.execPath, script, ...process.argv.slice(2)];
await import(script);
