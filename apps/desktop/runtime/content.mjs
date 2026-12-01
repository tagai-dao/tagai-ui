import { readFileSync } from "node:fs";
// Snapshot of TagAI src/config/bstocks.ts + reviewed creation-assets.json stock/ETF addresses.
const addresses = new Set(
  JSON.parse(
    readFileSync(new URL("./bstock-addresses.json", import.meta.url), "utf8"),
  ),
);
export const isBStock = (row) =>
  Number(row.chainId || 56) === 56 &&
  (row.assetCategory === "stock" ||
    row.isStockToken === true ||
    addresses.has(String(row.token).toLowerCase()));
const rowsOf = (data) =>
  Array.isArray(data) ? data : data?.rows || data?.list || [];
export async function loadContent(api, input = {}) {
  const page = Number(input.page || 0),
    size = 30;
  if (!Number.isSafeInteger(page) || page < 0 || page > 1000)
    throw new Error("无效页码");
  const keyword = String(input.query || "")
    .trim()
    .slice(0, 100);
  const wrap = (result, rows, hasMore) => ({
    ...result,
    data: {
      rows,
      hasMore,
      page,
      nextPage: page + 1,
      total: result.data?.total ?? result.data?.totalUsers,
    },
  });
  switch (input.module) {
    case "etf": {
      if (/^0x[0-9a-f]{40}$/i.test(keyword)) {
        const detail = await api.get("basketDetail", { address: keyword });
        return wrap(detail, detail.data?.address ? [detail.data] : [], false);
      }
      const result = await api.get("baskets", { page, size });
      const rows = rowsOf(result.data);
      return wrap(
        result,
        rows,
        (page + 1) * size < Number(result.data?.total || 0),
      );
    }
    case "bstocks": {
      const result = await api.get("stocks");
      const rows = rowsOf(result.data)
        .filter(isBStock)
        .filter(
          (row) =>
            !keyword ||
            `${row.tick} ${row.name} ${row.token}`
              .toLowerCase()
              .includes(keyword.toLowerCase()),
        )
        .sort(
          (a, b) => Number(b.marketCapUsd || 0) - Number(a.marketCapUsd || 0),
        );
      return {
        ...wrap(
          result,
          rows.slice(page * size, (page + 1) * size),
          (page + 1) * size < rows.length,
        ),
        data: {
          rows: rows.slice(page * size, (page + 1) * size),
          hasMore: (page + 1) * size < rows.length,
          page,
          nextPage: page + 1,
          total: rows.length,
        },
      };
    }
    case "home": {
      const trending = input.tab === "trending";
      const source =
        !trending && ["fomo", "gmgn", "pump"].includes(input.source)
          ? input.source
          : undefined;
      const requests = [
        api.get(trending ? "homeTrending" : "homeNew", {
          pages: page,
          ...(source ? { source } : {}),
        }),
      ];
      if (!trending && !source)
        requests.push(api.get("homeTrades", { pages: page }));
      const settled = await Promise.allSettled(requests);
      const successes = settled
        .filter((r) => r.status === "fulfilled")
        .map((r) => r.value);
      if (!successes.length)
        throw new Error(settled[0].reason?.message || "Feed 暂时不可用");
      const posts = [];
      settled.forEach((r, index) => {
        if (r.status === "fulfilled")
          posts.push(
            ...rowsOf(r.value.data).map((row) => ({
              ...row,
              feedKind: index === 0 ? "post" : "trade",
            })),
          );
      });
      if (!trending) posts.sort((a, b) => feedTime(b) - feedTime(a));
      return {
        ...successes[0],
        stale: successes.some((r) => r.stale),
        warning: settled.some((r) => r.status === "rejected")
          ? "部分信息流暂不可用，已显示其余来源。"
          : successes.find((r) => r.warning)?.warning,
        data: {
          rows: posts,
          hasMore: successes.some((r) => rowsOf(r.data).length >= size),
          nextPage: page + 1,
        },
      };
    }
    case "ipshare": {
      const tab = ["pnl", "earn"].includes(input.tab) ? input.tab : "ipshare";
      const period = ["1d", "7d", "30d", "all"].includes(input.period)
        ? input.period
        : tab === "pnl"
          ? "7d"
          : "all";
      const category = [
        "all",
        "social",
        "nft_holding",
        "index_pool",
        "staking",
      ].includes(input.category)
        ? input.category
        : "all";
      const result = await api.get(
        tab === "pnl" ? "pnl" : tab === "earn" ? "rewards" : "ipshares",
        tab === "ipshare"
          ? { pages: page, keyword }
          : { page, size, period, ...(tab === "earn" ? { category } : {}) },
      );
      const rows = rowsOf(result.data);
      if (tab === "ipshare") {
        let usd = null;
        try {
          const quote = await api.get("bnb");
          const value =
            typeof quote.data === "object"
              ? (quote.data?.price ?? quote.data?.ethPrice)
              : quote.data;
          if (!quote.stale && Number(value) > 0) usd = Number(value);
        } catch {}
        return wrap(
          result,
          rows.map((row) => ({
            ...row,
            priceUsd:
              usd != null &&
              row.supply != null &&
              Number.isFinite(Number(row.supply)) &&
              Number(row.supply) >= 0
                ? (Number(row.supply) ** 2 / 100000) * usd
                : null,
          })),
          rows.length >= size,
        );
      }
      return wrap(result, rows, result.data?.hasMore ?? rows.length >= size);
    }
    default:
      throw new Error("不支持的内容模块");
  }
}
export function feedTime(row) {
  if (row.timestamp != null) return Number(row.timestamp) * 1000;
  const value = Date.parse(row.tweetTime || row.createdAt || "");
  return Number.isFinite(value) ? value : 0;
}
