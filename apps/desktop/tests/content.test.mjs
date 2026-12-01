import test from "node:test";
import assert from "node:assert/strict";
import { loadContent, isBStock } from "../runtime/content.mjs";
import { TagAI } from "../runtime/api.mjs";
import { readFileSync } from "node:fs";
test("Desktop bStocks registry stays aligned with the reviewed TagAI web registry", () => {
  const source = readFileSync(
    new URL("../../../src/config/bstocks.ts", import.meta.url),
    "utf8",
  );
  const block = source
    .split("export const BSC_BSTOCK_TOKEN_ADDRESSES = [")[1]
    .split("] as const")[0];
  const assets = JSON.parse(
    readFileSync(
      new URL("../../../src/utils/v13/creation-assets.json", import.meta.url),
      "utf8",
    ),
  );
  const expected = [
    ...new Set(
      [...block.matchAll(/0x[0-9a-fA-F]{40}/g)]
        .map((row) => row[0].toLowerCase())
        .concat(
          assets
            .filter((row) => ["stock", "etf"].includes(row.assetType))
            .map((row) => row.address.toLowerCase()),
        ),
    ),
  ].sort();
  const actual = JSON.parse(
    readFileSync(
      new URL("../runtime/bstock-addresses.json", import.meta.url),
      "utf8",
    ),
  ).sort();
  assert.deepEqual(actual, expected);
});
const result = (data) => ({
  data,
  source: "fixture",
  fetchedAt: 123,
  stale: false,
});
test("ETF uses basket registry and stock classification uses reviewed addresses, never ticker names", async () => {
  assert.equal(
    isBStock({
      chainId: 56,
      token: "0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436",
    }),
    true,
  );
  assert.equal(
    isBStock({ chainId: 56, token: "0x" + "11".repeat(20), tick: "NVDA" }),
    false,
  );
  assert.equal(isBStock({ chainId: 4663, assetCategory: "stock" }), false);
  const seen = [];
  const api = {
    get: async (name, params) => {
      seen.push({ name, params });
      return result(
        name === "baskets"
          ? { list: [{ address: "basket", name: "ETF" }], total: 31 }
          : [
              { assetCategory: "stock", chainId: 56, token: "stock" },
              { tick: "NVDA", token: "fake" },
            ],
      );
    },
  };
  const etf = await loadContent(api, { module: "etf", page: 0 });
  assert.equal(seen[0].name, "baskets");
  assert.equal(etf.data.hasMore, true);
  const stock = await loadContent(api, { module: "bstocks" });
  assert.deepEqual(
    stock.data.rows.map((row) => row.token),
    ["stock"],
  );
  await assert.rejects(loadContent(api, { module: "unknown" }), /不支持/);
});
test("Home Feed merges public posts with trades, Trending retains backend ranking, partial failures remain visible", async () => {
  const api = {
    get: async (name) =>
      name === "homeTrades"
        ? result([{ transHash: "tx", timestamp: 200 }])
        : result([
            { tweetId: "rank1", tweetTime: new Date(100000).toISOString() },
            { tweetId: "rank2", tweetTime: new Date(300000).toISOString() },
          ]),
  };
  const fresh = await loadContent(api, { module: "home", tab: "new" });
  assert.deepEqual(
    fresh.data.rows.map((row) => row.tweetId || row.transHash),
    ["rank2", "tx", "rank1"],
  );
  const trending = await loadContent(api, { module: "home", tab: "trending" });
  assert.deepEqual(
    trending.data.rows.map((row) => row.tweetId),
    ["rank1", "rank2"],
  );
  const partial = await loadContent(
    {
      get: (name) =>
        name === "homeTrades"
          ? Promise.reject(new Error("503"))
          : api.get(name),
    },
    { module: "home" },
  );
  assert.equal(partial.data.rows.length, 2);
  assert.match(partial.warning, /部分/);
});
test("BUIDLer selects the actual IPShare, PnL and rewards endpoints and preserves periods", async () => {
  const seen = [];
  const api = {
    get: async (name, params) => {
      seen.push({ name, params });
      return result(
        name === "bnb"
          ? 500
          : name === "ipshares"
            ? [{ ethAddr: "subject", supply: 10 }]
            : { rows: [{ twitterId: "user" }], hasMore: true },
      );
    },
  };
  const ip = await loadContent(api, { module: "ipshare" });
  assert.equal(ip.data.rows[0].priceUsd, 0.5);
  await loadContent(api, { module: "ipshare", tab: "pnl", period: "30d" });
  await loadContent(api, {
    module: "ipshare",
    tab: "earn",
    category: "staking",
  });
  assert.equal(seen.find((row) => row.name === "pnl").params.period, "30d");
  assert.equal(
    seen.find((row) => row.name === "rewards").params.category,
    "staking",
  );
});
test("stock USD conversion shares the existing valid BNB reference without mistaking native price for USD", async () => {
  const api = new TagAI(async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({
      c: 0,
      d: url.pathname.includes("getETHPrice")
        ? 500
        : [{ price: 0.1, marketCap: 10 }],
    }),
  }));
  const stocks = await api.get("stocks");
  assert.equal(stocks.data[0].priceUsd, 50);
  assert.equal(stocks.data[0].marketCapUsd, 5000);
});
