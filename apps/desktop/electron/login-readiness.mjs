// Do not run the SPA or send a session/token to determine deployment readiness.
export const loginEntry = "https://tagai.fun/bsc/account/login";
const sessionEndpoint = "https://bsc-api.tagai.fun/tagclaw/desktop/me";
const missingPage =
  "TagAI 官网尚未提供桌面登录页，暂时无法登录。请在网页版本上线后重试。";
const missingApi =
  "TagAI 桌面会话服务尚未就绪，暂时无法登录。请在服务上线后重试。";
async function loginHead(response) {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const decoder = new TextDecoder();
  let html = "",
    remaining = 32768;
  try {
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      html += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.byteLength;
      const head = html.split(/<\/head\s*>|<body\b/i, 1)[0];
      if (
        (head.match(/<meta\s+[^>]{0,512}>/gi) || []).some(
          (tag) =>
            /\sname=["']tagai-desktop-login["']/i.test(tag) &&
            /\scontent=["']1["']/i.test(tag),
        )
      )
        return true;
      if (head !== html) break;
    }
    return false;
  } finally {
    void reader.cancel().catch(() => {});
  }
}
export async function checkLoginReadiness(fetcher) {
  const options = {
    method: "GET",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  };
  let pageReady, apiReady;
  try {
    const r = await fetcher(loginEntry, options);
    if (!r.ok && ![404, 410].includes(r.status)) {
      void r.body?.cancel().catch(() => {});
      throw Error();
    }
    if (r.ok && /^text\/html\b/i.test(r.headers.get("content-type") || ""))
      pageReady = await loginHead(r);
    else void r.body?.cancel().catch(() => {});
  } catch {
    throw Error("无法连接 TagAI 登录网页，请稍后重试或检查网络连接。");
  }
  if (!pageReady) throw Error(missingPage);
  try {
    // The real endpoint challenges an anonymous request with JSON 401. A
    // generic HTTP 200 SPA/404 must not prompt somebody to enter credentials.
    const r = await fetcher(sessionEndpoint, options);
    apiReady =
      r.status === 401 &&
      /^application\/json\b/i.test(r.headers.get("content-type") || "");
    void r.body?.cancel().catch(() => {});
    if (r.status >= 500 || r.status === 429 || r.status === 403) throw Error();
  } catch {
    throw Error("无法连接 TagAI 桌面会话服务，请稍后重试或检查网络连接。");
  }
  if (!apiReady) throw Error(missingApi);
}
