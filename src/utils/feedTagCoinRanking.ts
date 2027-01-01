// BSC ACE has an anomalous imported-token supply/market cap in the index.
// Exclude this contract from the Feed ranking only, pending a data correction.
// Do not block the community, trades, or unrelated tokens with the same tick.
const BSC_EXCLUDED_RANKING_TOKENS = new Set([
  '0xc27a719105a987b4c34116223cae8bd8f4b5def4',
])

type RankingToken = { token: string; marketCap?: number | string | null }

export function rankFeedTagCoins<T extends RankingToken>(communities: readonly T[], chainId: number): T[] {
  return communities
    .filter(community => chainId !== 56 || !BSC_EXCLUDED_RANKING_TOKENS.has(community.token?.toLowerCase()))
    .sort((a, b) => (parseFloat(String(b.marketCap)) || 0) - (parseFloat(String(a.marketCap)) || 0))
}
