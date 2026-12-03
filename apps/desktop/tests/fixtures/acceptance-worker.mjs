// Only this isolated fixture may talk to the loopback staging backend. Do
// not add a configurable production identity server to the signed app.
const base = new URL(process.env.TAGCLAW_FIXTURE_API);
if (base.hostname !== "127.0.0.1" || base.protocol !== "http:")
  throw Error("Loopback fixture required");
const send = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const u = new URL(url);
  if (
    u.origin !== "https://bsc-api.tagai.fun" ||
    !u.pathname.startsWith("/tagclaw/desktop/")
  )
    throw Error("External fetch disabled in acceptance worker");
  return send(new URL(u.pathname + u.search, base), options);
};
await import("../../runtime/worker.mjs");
