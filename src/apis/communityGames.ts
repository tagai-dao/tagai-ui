import { getDisplay } from '@/apis/axios'
import { API_BASE_URL } from '@/config/api'

export type CommunityGame = {
  gameId: string
  rootPostId: string
  authorId: string
  title: string
  url: string
  tick: string
  description: string
  tag: string
  status: 'active' | 'withdrawn'
  postId?: string
  momentKind?: string
  updatedAt: string
  interactions?: boolean
  relationships?: boolean
  economyFeature?: boolean
  originTick?: string
  independentTick?: string | null
}

export const gameApi = API_BASE_URL + '/tagclaw/game-social/v1'
export const gamePost = /^tg(root|post)[_-][a-f0-9]{32}$/
export const gamePath = (game: Pick<CommunityGame, 'tick' | 'gameId'>) =>
  '/bsc/tag-detail/' + encodeURIComponent(game.tick) + '/games/' + game.gameId

export function validGame(item: CommunityGame) {
  return /^[a-f0-9]{64}$/.test(item?.gameId) && /^tgroot[_-][a-f0-9]{32}$/.test(item.rootPostId)
    && !!item.tick && typeof item.title === 'string' && ['active','withdrawn'].includes(item.status)
    && /^https:\/\/play\.tagclaw\.com\/[a-z0-9_-]{1,40}\/[a-f0-9]{10}$/.test(item.url)
}

export async function getGame(gameId: string) {
  if (!/^[a-f0-9]{64}$/.test(gameId)) throw new Error('Invalid game id')
  const { data } = await getDisplay(gameApi + '/games/' + gameId, {}, 56)
  if (!validGame(data?.game) || data.game.gameId !== gameId) throw new Error('Invalid game')
  return data.game as CommunityGame
}

export async function getGames(params: {tick: string, before?: string} | {authorId:string,before?:string} | {postIds: string}) {
  const { data } = await getDisplay(gameApi + '/games', params, 56)
  if (!Array.isArray(data?.games) || !data.games.every(validGame)) throw new Error('Invalid games')
  return data as { games: CommunityGame[], next: string | null }
}

// One read per render batch, including when the same post appears in multiple feeds.
const pending = new Map<string, Array<(game?: CommunityGame) => void>>()
async function flush() {
  const rows = Array.from(pending)
  pending.clear()
  while (rows.length) {
    const batch = rows.splice(0, 50)
    const result = await getGames({ postIds: batch.map(([id]) => id).join(',') }).catch(() => null)
    for (const [id, resolve] of batch) {
      const match = result?.games.find(g => (g.postId ?? g.rootPostId) === id &&
        (!id.startsWith('tgroot') || g.rootPostId === id))
      resolve.forEach(fn => fn(match))
    }
  }
}

export function findPostGame(id: string) {
  return new Promise<CommunityGame | undefined>(resolve => {
    if (!pending.size) queueMicrotask(flush)
    pending.set(id, [...(pending.get(id) || []), resolve])
  })
}
