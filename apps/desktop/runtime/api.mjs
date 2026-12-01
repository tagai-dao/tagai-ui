const BASE = "https://bsc-api.tagai.fun";
const resources = {
  catalog: "/community/catalogPage",
  detail: "/community/detail",
  search: "/community/search",
  bnb: "/tiptag/getETHPrice",
  feed: "/tagclaw/world/feed",
  baskets: "/basket/list",
  basketDetail: (params) => {
    if (!/^0x[0-9a-f]{40}$/i.test(params.address || ""))
      throw new Error("无效篮子地址");
    return `/basket/${params.address}`;
  },
  stocks: "/community/getImportedCommunityInfo",
  homeNew: "/tweets/byTime",
  homeTrending: "/tweets/byTrending",
  homeTrades: "/community/tradeFeed",
  ipshares: "/ipshare/list",
  pnl: "/pnl/leaderboard",
  rewards: "/rewards/leaderboard",
};
export class TagAI {
  constructor(fetcher = fetch) {
    this.fetch = fetcher;
    this.cache = new Map();
  }
  async get(resource, params = {}, signal) {
    if (!Object.hasOwn(resources, resource))
      throw new Error("未支持的数据接口");
    const resourcePath =
      typeof resources[resource] === "function"
        ? resources[resource](params)
        : resources[resource];
    const url = new URL(resourcePath, BASE);
    for (const [key, value] of Object.entries(params))
      if (value != null) url.searchParams.set(key, String(value));
    const key = url.toString(),
      previous = this.cache.get(key);
    try {
      const response = await this.fetch(url, {
        headers: { "X-Chain-Id": "56" },
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
          : AbortSignal.timeout(20000),
      });
      if (response.status === 410)
        throw new Error("CATALOG_EXPIRED：榜单快照已过期，请刷新第一页");
      if (!response.ok)
        throw new Error(`TagAI 数据服务暂不可用 (${response.status})`);
      let data = await response.json();
      if (data?.success === false || (data?.c != null && data.c !== 0))
        throw new Error(data.message || data.m || "数据请求失败");
      if (data?.c === 0) data = data.d;
      if (["catalog", "search", "detail", "stocks"].includes(resource)) {
        let usd;
        try {
          const quote = await this.get("bnb", {}, signal);
          if (!quote.stale)
            usd = Number(
              typeof quote.data === "object"
                ? (quote.data.price ?? quote.data.ethPrice)
                : quote.data,
            );
        } catch {}
        const enrich = (row) => {
          const valid = (n) =>
            n !== null &&
            n !== undefined &&
            n !== "" &&
            Number.isFinite(Number(n)) &&
            Number(n) > 0;
          return {
            ...row,
            priceUsd: valid(row.priceUsd ?? row.priceUSD)
              ? Number(row.priceUsd ?? row.priceUSD)
              : usd > 0 && valid(row.price)
                ? Number(row.price) * usd
                : null,
            marketCapUsd: valid(row.marketCapUsd ?? row.marketCapUSD)
              ? Number(row.marketCapUsd ?? row.marketCapUSD)
              : usd > 0 && valid(row.marketCap)
                ? Number(row.marketCap) * usd
                : null,
          };
        };
        if (Array.isArray(data)) data = data.map(enrich);
        else if (Array.isArray(data?.rows))
          data = { ...data, rows: data.rows.map(enrich) };
        else if (data?.token) data = enrich(data);
      }
      const value = {
        data,
        source: url.toString(),
        fetchedAt: Date.now(),
        stale: false,
      };
      this.cache.set(key, value);
      // Bounded in-memory cache; no credentials or invented zero values.
      if (this.cache.size > 100)
        this.cache.delete(this.cache.keys().next().value);
      return value;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error.message.startsWith("CATALOG_EXPIRED")) throw error;
      if (previous) return { ...previous, stale: true, warning: error.message };
      throw error;
    }
  }
}
