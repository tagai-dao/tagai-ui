async function indexedAssets(address, fetcher) {
  const res = await fetcher(
    "https://bsc-api.tagai.fun/world-data/profile/" + address.toLowerCase(),
    {
      redirect: "error",
      headers: { "X-Chain-Id": "56" },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!res.ok) throw new Error("TagAI 社区资产快照暂不可用");
  const profile = await res.json();
  if (
    profile.wallet?.toLowerCase() !== address.toLowerCase() ||
    !["pending", "ready", "unavailable"].includes(profile.state) ||
    !Array.isArray(profile.assets)
  )
    throw new Error("无效的 TagAI 资产快照");
  return {
    state: profile.state,
    refreshing: profile.refreshing === true,
    block: profile.block,
    asOf: profile.snapshotTime,
    assets: profile.assets
      .filter(
        (a) =>
          a.kind === "native" || (/^[0-9]+$/.test(a.raw) && BigInt(a.raw) > 0n),
      )
      .map((a) => ({ key: a.assetId, symbol: a.symbol, amount: a.amount })),
  };
}

// Different snapshots can have different blocks. Return them separately; no combined valuation.
export async function accountAssets(identity, fetcher = fetch, readCore) {
  const s = await identity.verified(),
    { id, walletAddress: address } = s.account;
  if (!address) return { id, state: "unbound", address: null, assets: [] };
  if (!/^0x[0-9a-f]{40}$/i.test(address))
    throw new Error("TagAI 账户返回了无效地址");
  const [index, direct] = await Promise.allSettled([
    indexedAssets(address, fetcher),
    readCore ? Promise.resolve().then(() => readCore(address)) : null,
  ]);
  if (
    identity.session !== s ||
    s.account.walletAddress !== address ||
    !identity.state().account
  )
    throw new Error("TagAI 账号已变更");
  const core = direct.status === "fulfilled" ? direct.value : null;
  const validCore =
    core?.wallet === address.toLowerCase() &&
    core.chainId === 56 &&
    Number.isSafeInteger(core.blockNumber) &&
    core.blockNumber > 0 &&
    Array.isArray(core.assets) &&
    core.assets.length === 3;
  if (index.status === "rejected" && !validCore)
    throw new Error("TagAI 资产暂不可用，未能确认余额，请重试");
  return {
    id,
    address,
    ...(index.status === "fulfilled"
      ? index.value
      : { state: "unavailable", assets: [] }),
    core: validCore
      ? {
          block: core.blockNumber,
          asOf: core.blockTimestamp * 1000,
          assets: core.assets,
        }
      : null,
    coreUnavailable: !!readCore && !validCore,
  };
}
