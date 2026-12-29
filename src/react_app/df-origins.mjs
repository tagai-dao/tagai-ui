export const dfOrigin = 'https://df.tagai.fun'
export const localDfOrigin = 'http://127.0.0.1:18649'

export function gameOriginForChain(chainId) {
  if (chainId === 56) return dfOrigin
  if (chainId === 31337) return localDfOrigin
  return undefined
}

export function acceptsGameRequest(origin, chainId) {
  return !!origin && gameOriginForChain(chainId) === origin
}

export async function checkPublishedRound(draft) {
  if (draft.chainId !== 56) return
  const response = await fetch(dfOrigin + '/round.json', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('无法核对 Dark Forest 正式游戏局。')
  const round = await response.json()
  const allowed = draft.funding !== undefined ? [round] : [round, ...(round.previousRounds ?? [])]
  if (round.status === 'pending' || round.origin !== dfOrigin || round.chainId !== 56 ||
      !allowed.some(item =>
        typeof item.world === 'string' && item.world.toLowerCase() === draft.world.toLowerCase()))
    throw Error('此 World 不在 Dark Forest 正式游戏局列表中。')
}
