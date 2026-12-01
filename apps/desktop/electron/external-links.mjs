// Keep validation separate from opening: callers must forward the original URL unchanged.
export function validateExternalLink(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("无效的外部链接");
  }
  const hosts = [
    "tagai.fun",
    "www.binance.com",
    "web3.binance.com",
    "app.binance.com",
    "bscscan.com",
  ];
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !hosts.includes(url.hostname)
  )
    throw new Error(`不允许的外部链接（${url.protocol}//${url.hostname}）`);
  return value;
}
