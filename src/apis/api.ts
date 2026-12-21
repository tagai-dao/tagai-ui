import { registerV13 } from '@/utils/v13/creation'
import { get, post, put, getDisplay } from "./axios"
import { BACKEND_API_URL, VP_CONSUME } from '@/config'
import type { Community, CreateCommunity } from '@/types'
import { useChainStore } from '@/stores/chain'

import { createDisplayReader } from '@/utils/displayRead'
let displayStorage: Storage | undefined
try { displayStorage = window.localStorage } catch (_) {}
const readDisplay = createDisplayReader((path, query, chainId) => getDisplay(BACKEND_API_URL + path, query, chainId), displayStorage)
// Only the explicitly selected display APIs below use this cache.
function publicRead(path: string, params?: Record<string, unknown>) {
  const chainId = useChainStore().activeChainId
  return readDisplay(path, params ?? {}, chainId)
}
export const invalidatePublicReads = (paths: string[]) => readDisplay.invalidate(paths, useChainStore().activeChainId)
// The basket view already displays its saved cards while loading. Await the
// latest membership here so newly registered indices cannot stay hidden.
export const getBasketListSnapshot = (page: number, size: number, chainId: number) => readDisplay('/basket/list', { page, size }, chainId, 30000, true)

import type { PoolTvlResponse, ClPositionsIndexResponse } from '@/types/liquidity'
import type {
  AiChannelDetail,
  AiChannelPage,
  AiChannelReactionInput,
  AiChannelReplyInput,
  AiChannelReplyResult,
  AiChannelRewards,
  AiChannelClaimOrder,
} from '@/types/aiChannel'

/************************************ common **********************************/
export const getEthPrice = async (chainId = useChainStore().activeChainId, force = false) =>
  readDisplay('/tiptag/getETHPrice', {}, chainId, 30000, force)

/** PCS Infinity 池储备（The Graph 代理，12s 缓存） */
export const getPoolTvl = async (poolId: string) =>
  get(BACKEND_API_URL + '/tiptag/pool-tvl', { poolId }) as Promise<PoolTvlResponse>

/** 用户 CL 仓位 tokenId 列表（The Graph 代理，30min 缓存） */
export const getClPositions = async (owner: string) =>
  get(BACKEND_API_URL + '/tiptag/cl-positions', { owner }) as Promise<ClPositionsIndexResponse>

/** 用户修改流动性后清除 cl-positions 缓存 */
export const invalidateClPositionsCache = async (owner: string) =>
  post(BACKEND_API_URL + '/tiptag/cl-positions/invalidate-cache', { owner })

export const getUserBitip = async (btcAddress: string) =>
  get("https://api.bitip.social/inscription/listByHolder", {btcAddress})

export const uiLog = async (info: any) =>
  get(BACKEND_API_URL + '/tiptag/ui-log', info)

export const reportLog = async (info: any) =>
  post(BACKEND_API_URL + '/tiptag/log', {log: info})

/************************************ twitter auth **********************************/
export const checkAccessToken = async (twitterId: string) =>
  post(BACKEND_API_URL + '/auth/checkAccessToken', {twitterId})

export const twitterRefreshAccessToken = async (twitterId: string) =>
  post(BACKEND_API_URL + '/auth/refresh', {twitterId})

export const twitterAuth = async (referee?: string | null | undefined, authLike: boolean = true, authPost: boolean = true) => 
  get(BACKEND_API_URL + '/auth/login', { referee, authLike, authPost })

export const needLogin = async (twitterId: string) =>
  post(BACKEND_API_URL + '/auth/needLogin', {twitterId})

export const twitterLogin = async (state: string) =>
  get(BACKEND_API_URL + '/user/login', { state })

export const privyLogin = async (privyAccessToken: string, accessToken: string, refreshToken: string) =>
  get(BACKEND_API_URL + '/auth/login', { privyAccessToken, accessToken, refreshToken })

export const privyEmailLogin = async (accessToken: string, email: string) => 
  post(
    BACKEND_API_URL + '/auth/loginEmail',
    { email },
    { headers: { Authorization: `Bearer ${accessToken}` } }
  )

export const privyGoogleLogin = async (accessToken: string) =>
  post(BACKEND_API_URL + '/auth/loginGoogle', {}, {
    headers: { Authorization: `Bearer ${accessToken}` }
  })

export const twitterLogout = async (twitterId: string) =>
  get(BACKEND_API_URL + '/auth/logout', {twitterId})

export const registerSteem = async (params: any) => 
  post(BACKEND_API_URL + '/register', params)

export const checkRegister = async (twitterId: string) =>
  post(BACKEND_API_URL + '/register/check', { twitterId })

export const checkFarcaster = async (fid: string) =>
  get(BACKEND_API_URL + '/user/checkFarcasterUsed', { fid })

export const requestWalletBinding = async (ethAddr: string, twitterId: string) =>
  post(BACKEND_API_URL + '/user/bondEthChallenge', { ethAddr, twitterId }, { refreshAuth: false }) as Promise<{ nonce: string, message: string }>

export const bondEth = async (ethAddr: string, twitterId: string, signature: `0x${string}`, nonce: string) =>
  post(BACKEND_API_URL + '/user/bondEth', { ethAddr, twitterId, signature, nonce })

export const bondEthByPrivyAccToken = async (twitterId: string, ethAddr: string, privyAccessToken: string) =>
  post(BACKEND_API_URL + '/user/bondEthByPrivyAccessToken', { twitterId, ethAddr, privyAccessToken })

/************************************ user api **********************************/
export const getUserProfile = (twitterId?: string, username?: string) =>
  get(BACKEND_API_URL + '/user/getUserProfile', {twitterId, username})

export const getEthAddressByTwitterId = async (twitterId: string): Promise<string | null> => {
  try {
    const user = await getUserProfile(twitterId) as any;
    return user?.ethAddr || null;
  } catch (error) {
    console.error('Failed to get eth address by twitter id:', error);
    return null;
  }
}

export const updateEmailProfile = (twitterId: string, username: string, profile: string) =>
  post(BACKEND_API_URL + '/user/updateEmailProfile', { twitterId, username, profile })

export const checkEthUsed = async (ethAddr: string) =>
  get(BACKEND_API_URL + '/user/checkEthUsed', { ethAddr })

export const checkEns = async (ethAddr: string) => 
  get(BACKEND_API_URL + '/user/getENS', {ethAddr})

export const getVPOP = async (twitterId: string) => 
  post(BACKEND_API_URL + '/user/getVPOP', {twitterId})

export const getHoldingList = async (twitterId: string, ethAddr: string, pages?: number) =>
  post(BACKEND_API_URL + '/community/holdingList', { twitterId, ethAddr, pages })

export const getNewMessageCount = async (twitterId: string, lastReadMessageTime?: string) =>
  post(BACKEND_API_URL + '/user/getNewMessageCount', { twitterId, lastReadMessageTime})

export const getMessages = async (twitterId: string) =>
  post(BACKEND_API_URL + '/user/getMessages', { twitterId })

export const readAllMessage = async (twitterId: string) =>
  post(BACKEND_API_URL + '/user/readAllMessage', {twitterId})

export const redeemIxoReward = async (twitterId: string, token: string) =>
  post(BACKEND_API_URL + '/community/redeemToken', {twitterId, token})
/************************************ tweets **********************************/
export const getCommunityNewTweets = async (tick: string, twitterId?: string, pages?: number) =>
  publicRead('/curation/communityTweets', {tick, twitterId, pages})

export const getCommunityTrendingTweets = async (tick: string, twitterId?: string, pages?: number) =>
  publicRead('/curation/communityTrendingTweets', {tick, twitterId, pages})

export const getCommunitySpaceTweets = async (tick: string, twitterId?: string, pages?: number) =>
  publicRead('/curation/communitySpaceTweets', {tick, twitterId, pages})

export const getCommunityTippedTweets = async (tick: string, twitterId?: string, pages?: number) =>
  publicRead('/curation/communityTippedTweets', {tick, twitterId, pages})

export type ExternalCalloutSource = 'gmgn' | 'fomo' | 'pump'

export const getCommunityCallouts = async (
  tick: string,
  source: ExternalCalloutSource,
  twitterId?: string,
  pages?: number,
) => publicRead('/curation/communityCallouts', { tick, source, twitterId, pages })

export const getAiChannels = async (
  tick: string,
  cursor?: string,
  limit: number = 30,
) =>
  get(BACKEND_API_URL + '/ai/channels', { tick, cursor, limit }) as Promise<AiChannelPage>

export const getAiChannelMessages = async (
  channelId: number,
  tick?: string,
  twitterId?: string,
) =>
  get(
    BACKEND_API_URL + `/ai/channels/${channelId}/messages`,
    { tick, twitterId },
  ) as Promise<AiChannelDetail>

export const createAiChannelReply = async (
  channelId: number,
  input: AiChannelReplyInput,
) =>
  post(
    BACKEND_API_URL + `/ai/channels/${channelId}/replies`,
    input,
  ) as Promise<AiChannelReplyResult>

export const setAiChannelReaction = async (
  channelId: number,
  input: AiChannelReactionInput,
) =>
  post(
    BACKEND_API_URL + `/ai/channels/${channelId}/reactions`,
    input,
  ) as Promise<AiChannelReactionInput & { channelId: number }>

export const getAiChannelRewards = async (twitterId: string, tick: string) =>
  get(BACKEND_API_URL + '/ai/channels/rewards', { twitterId, tick }) as Promise<AiChannelRewards>

export const createAiChannelRewardClaim = async (twitterId: string, tick: string) =>
  post(BACKEND_API_URL + '/ai/channels/rewards/claim', { twitterId, tick }) as Promise<AiChannelClaimOrder>

export const confirmAiChannelRewardClaim = async (
  twitterId: string,
  tick: string,
  orderId: string,
  txHash: string,
) => post(BACKEND_API_URL + '/ai/channels/rewards/claimed', {
  twitterId,
  tick,
  orderId,
  txHash,
})

export const getUserTweets = async (twitterId: string, pages?: number) =>
  get(BACKEND_API_URL + '/curation/userTweets', {twitterId, pages})

export const getUsernameTweets = async (username: string) =>
  get(BACKEND_API_URL + '/curation/usernameTweets', {username})

export const getUserBlinks = async (twitterId: string, pages?: number) =>
  get(BACKEND_API_URL + '/curation/userBlinks', {twitterId, pages})

export const getTweetById = async (tweetId: string, twitterId?: string) =>
  get(BACKEND_API_URL + '/curation/getTweetById', {tweetId, twitterId})

export const getTweetBySpaceId = async (spaceId: string, twitterId?: string) =>
  get(BACKEND_API_URL + '/curation/getTweetBySpaceId', {spaceId, twitterId})

export const getReplyOfTweet = async (tweetId: string, pages?: number) =>
  get(BACKEND_API_URL + '/curation/getReplyOfTweet', {tweetId, pages})

export const tweet = async (twitterId: string, text: string, tick: string) =>
  post(BACKEND_API_URL + '/curation/tweet', {twitterId, text, tick})

export const tweetWithSpace = async (twitterId: string, text: string, tick: string, spaceId: string) =>
  post(BACKEND_API_URL + '/curation/tweetWithSpace', {twitterId, text, tick, spaceId})

export const newLike = async (twitterId: string, tweetId: string, tick: string) =>
  post(BACKEND_API_URL + '/curation/like', {twitterId, tweetId, tick})

export const newRetweet = async (twitterId: string, tweetId: string, tick: string) =>
  post(BACKEND_API_URL + '/curation/retweet', {twitterId, tweetId, tick})

export const newCurate = async (twitterId: string, tweetId: string, tick: string, vp: number) =>
  post(BACKEND_API_URL + '/curation/curate', {twitterId, tweetId, tick, vp})

export const newReply = async (twitterId: string, tweetId: string, text: string, tick: string) =>
  post(BACKEND_API_URL + '/curation/reply', { twitterId, tweetId, text, tick })

export const newQuote = async (twitterId: string, tweetId: string, text: string, tick: string) =>
  post(BACKEND_API_URL + '/curation/quote', { twitterId, tweetId, text, tick })

export const getNewTweets = async (
  twitterId: string | null | undefined,
  pages?: number,
  source?: 'x' | 'fomo' | 'gmgn' | 'pump'
) => publicRead('/tweets/byTime', {pages, twitterId, source})

export const getTrendingTweets = async (twitterId: string | null | undefined, pages?: number) =>
    publicRead('/tweets/byTrending', {pages, twitterId})


/************************************ community **********************************/
export const createCommunity = async (params: CreateCommunity) => 
  [13, 14, 15, 16, 17, 18, 19].includes(Number(params.version)) ? registerV13(params) : post(BACKEND_API_URL + '/community/createCommunity', params)

export const importCommunity = async (importInfo: CreateCommunity, ethAddr: string, signature: string, infoStr: string) =>
  post(BACKEND_API_URL + '/community/importCommunity', {importInfo, ethAddr, signature, infoStr})

export const validateImportPool = async (token: string, pair: string, dexVersion: number, ethAddr: string): Promise<any> =>
  post(BACKEND_API_URL + '/community/validateImportPool', { token, pair, dexVersion, ethAddr })

export const checkImportTokenDeployed = async (transferHash: string) =>
  get(BACKEND_API_URL + '/community/checkImportTokenDeployed', {transferHash})

export const updateCommunityInfo = async (community: Community, twitterId: string) =>
  post(BACKEND_API_URL + '/community/updateInfo', {...community, twitterId})

export const getCommunityCredits = async (tick: string, pages?: number) =>
  publicRead('/community/communityCredits', {tick, pages})

export const getCommunityPredictionCredits = async (tick: string, pages?: number) =>
  publicRead('/community/communityPredictionCredits', {tick, pages})

export const trade = async (tick: string, twitterId: string, transHash?: string, commerceId?: string, token?: string, chainId = useChainStore().activeChainId) =>
  get(BACKEND_API_URL + '/community/trade', {tick, twitterId, transHash, commerceId, token}, { headers: { 'X-Chain-Id': String(chainId) } })

export const searchCommunity = async (tick: string) =>
  get(BACKEND_API_URL + '/community/search', { tick })

export const searchTick = async (tick: string) =>
  get(BACKEND_API_URL + '/community/searchTickOnly', { tick })

export type TagCoinSourceFilter = 'all' | 'agent' | 'agent-new' | 'agent-graduated' | 'memeetf' | 'launch' | 'import'

export const getCommunityByMarketCap = async (pages?: number, source: TagCoinSourceFilter = 'all') =>
  publicRead('/community/communityByMarketCap', { pages: pages ?? 0, source })

export const getCommunitiesByTrending = async (pages?: number, source: TagCoinSourceFilter = 'all') =>
  publicRead('/community/communitiesByTrending', { pages: pages ?? 0, source })

export const getCommunitiesByNew = async (pages?: number, source: TagCoinSourceFilter = 'all') =>
  publicRead('/community/communitiesByNew', { pages: pages ?? 0, source })

export const getCommunityDetail = async (tick: string, chainId = useChainStore().activeChainId, force = false) =>
  readDisplay('/community/detail', { tick }, chainId, 30000, force)

export type TokenCatalogPage = { rows: Community[]; catalogId: string; nextPage: number; hasMore: boolean; total: number }
export async function getTokenCatalogPage(sort: string, source: TagCoinSourceFilter, pages = 0, catalogId?: string): Promise<TokenCatalogPage> {
  // Catalog membership is pinned for pagination; refreshing must request a new
  // session rather than reusing an old browser/page snapshot's terminal state.
  const result = await getDisplay(BACKEND_API_URL + '/community/catalogPage', { sort, source, pages, catalogId }, useChainStore().activeChainId)
  return result.data as TokenCatalogPage
}

export const getCommunityDeployerIpshare = async (tick: string) =>
  get(BACKEND_API_URL + '/community/getDeployerIpshare', {tick})

export const getCreatedList = async (twitterId: string, ethAddr: string) =>
  post(BACKEND_API_URL + '/community/createdList', {twitterId, ethAddr})

export const getHolderList = async (token: string, pages?: number) =>
  publicRead('/community/holderList', { token, pages })

export const getHolderListOfImportToken = async (token: string, pages?: number) =>
  publicRead('/community/holderListOfImported', { token, pages })

export const getImportedCommunityInfo = async () =>
  publicRead('/community/getImportedCommunityInfo')

export const getTokenTradeList = async (token: string, pages?: number, platformOnly = false) => {
  const params = { token, pages, ...(platformOnly ? { platformOnly: '1' } : {}) }
  if (useChainStore().activeChainId === 56) return (await getDisplay(BACKEND_API_URL + '/community/tradeList', params, 56)).data
  return publicRead('/community/tradeList', params)
}

export const reportCurveTrade = (twitterId: string, report: Record<string, unknown>) =>
  post(BACKEND_API_URL + '/community/reportCurveTrade', { ...report, twitterId }, {
    headers: { 'X-Chain-Id': '56' }, timeout: 8000,
  })

export const getTradeFeed = async (pages?: number) =>
  publicRead('/community/tradeFeed', { pages })

export const getEventMarketMetrics = async (events: Array<{ token: string; timestamp: number }>, chainId: number): Promise<any[]> => {
  const rows = await readDisplay('/community/eventMarketMetrics', { events: JSON.stringify(events) }, chainId, 30000)
  if (!Array.isArray(rows)) throw new Error('Invalid historical metrics response')
  return rows
}

export const isTokenExist = async (tick: string) =>
  get(BACKEND_API_URL + '/community/isTokenExist', { tick, _: Date.now() })

export const getTokenTradeData = async (
  tick: string,
  timestamp: number | undefined,
  isNew: boolean,
  duration?: number,
) => get(BACKEND_API_URL + '/community/getTokenTradeData', {tick, timestamp, isNew, duration})

export const getConversationId = async (token: string) =>
  get(BACKEND_API_URL + '/community/getDeboxConversationIds', {token})

export const getCommunityDeployTweet = async (tick: string, twitterId: string) =>
  get(BACKEND_API_URL + '/curation/communityDeployTweet', {tick, twitterId})

/************************************ commerce **********************************/
export type CommerceType = 1 | 2 | 3

export type CommerceResolveResult = {
  commerceId: string
  chainId: number
  token: string | null
  publisher: { twitterId: string; address: string | null; username: string | null; name: string | null; profile: string | null }
  commerceType: CommerceType
  tweetId?: string | null
  fpmm?: string | null
  tick?: string | null
}

/** 创建代币销售 commerce（不代发 Twitter） */
export const createTokenCommerce = async (twitterId: string, tick: string, token: string) =>
  post(BACKEND_API_URL + '/commerce/newCommerce', { twitterId, tick, token })

/** 创建预测市场 commerce（不代发 Twitter） */
export const createPredictCommerce = async (
  twitterId: string,
  marketAddress: string,
  type: 'battle' | 'event',
  blinkLogo?: string,
) => post(BACKEND_API_URL + '/commerce/newPredictCommerce', { twitterId, marketAddress, type, blinkLogo })

/** 解析 commerce 类型，用于前端路由跳转 */
export const resolveCommerce = async (commerceId: string, chainId = useChainStore().activeChainId) =>
  get(BACKEND_API_URL + '/commerce/resolve', { commerceId }, { headers: { 'X-Chain-Id': String(chainId) }, timeout: 10000 }) as Promise<{ c: number; d: CommerceResolveResult }>

/** @deprecated 使用 createTokenCommerce */
export const newCommerce = async (_text: string, twitterId: string, tick: string, token: string) =>
  createTokenCommerce(twitterId, tick, token)

/** @deprecated 使用 resolveCommerce */
export const redirectTweet = async (commerceId: string) =>
  get(BACKEND_API_URL + '/commerce/redirectTweet', { commerceId })

/************************************ curation **********************************/
export const getOnlineSpaces = async () =>
  get(BACKEND_API_URL + '/space/onlineSpaces')

export const getSpaceInfoById = async (twitterId: string, spaceId: string) =>
  post(BACKEND_API_URL + '/space/getSpaceInfoById', {twitterId, spaceId})

export const getTweetCurateList = async (tweetId: string, pages?: number) =>
  get(BACKEND_API_URL + '/curation/tweetCurateList', {tweetId, pages})

export const getSpaceCurateList = async (tweetId: string, pages?: number) =>
  get(BACKEND_API_URL + '/curation/spaceCurateList', {tweetId, pages})

export const getSpaceCurationList = async (tweetId: string) =>
  get(BACKEND_API_URL + '/curation/spaceCurationList', {tweetId})

export const getMyCurationRewards = async (twitterId: string) =>
  get(BACKEND_API_URL + '/curation/userCurationRewards', {twitterId})

export const userUnclaimableCurationRewards = async (twitterId: string) =>
  get(BACKEND_API_URL + '/curation/userUnclaimableCurationRewards', {twitterId})

export const getClaimSignature = async (twitterId: string, tick: string) =>
  post(BACKEND_API_URL + '/curation/getUserClaimTagRewardSignature', {twitterId, tick})

export const setOrderClaimed = async (twitterId: string, orderId: string, hash: string, version: number) =>
  post(BACKEND_API_URL + '/curation/setOrderClaimed', {twitterId, orderId, hash, version})

/************************************ ipshare **********************************/
export const getIpshareInfo = async (ethAddr: string) =>
  get(BACKEND_API_URL + '/user/ipshare', {ethAddr})

export const getIPShareList = async (pages?: number, keyword?: string) =>
    publicRead('/ipshare/list', {pages, keyword})

export type IPShareMarketSummary = {
  chainId: number
  chain: string
  nativeSymbol: string
  tradeCount: number
  valueCaptureCount: number
  totalTradeVolume: number
  totalValueCaptured: number
}

export const getIPShareMarketSummary = async () =>
  publicRead('/ipshare/summary') as Promise<IPShareMarketSummary>

export const getIPShareHoldingList = async (ethAddr: string, pages?: number) =>
    get(BACKEND_API_URL + '/ipshare/holdingList', {ethAddr, pages})

export const getIPShareFee = async (ethAddr: string) =>
    get(BACKEND_API_URL + '/ipshare/kolFee', {ethAddr})

export const getCapturedFee = async (ethAddr: string) =>
    get(BACKEND_API_URL + '/ipshare/capturedFee', {ethAddr})

/************************************ clanker **********************************/
export const getClankerTickers = async () =>
  get(BACKEND_API_URL + '/clanker/ticks')

export const getClankerTickTweets = async (contract: string, pageIndex?: number) =>
  get(BACKEND_API_URL + '/clanker/tickTweets', {contract, pageIndex})

/************************************ ixo **********************************/
export const getTradeSignature = async (ethAddr: string) =>
  get(BACKEND_API_URL + '/pump/getTradeSignature', {ethAddr})

/************************************ twitter tip **********************************/
export const getPendingClaimTokens = async (twitterId: string) =>
  get(BACKEND_API_URL + '/twitterTip/pendingClaimTokens', {twitterId})

export const getClaimTipTokenSignature = async (twitterId: string) =>
  post(BACKEND_API_URL + '/twitterTip/getClaimSignature', {twitterId})

export const claimTokens = async (twitterId: string) =>
  post(BACKEND_API_URL + '/twitterTip/claimTokens', {twitterId})

export const getTipRecord = async (twitterId: string, pageIndex?: number, pages?: number) =>
  get(BACKEND_API_URL + '/twitterTip/tipList', {twitterId, pageIndex, pages})

export const getSettledTokens = async (twitterId: string) =>
  get(BACKEND_API_URL + '/twitterTip/settledTokens', {twitterId})

export const setNewToken = async (twitterId: string, tick: string) =>
  post(BACKEND_API_URL + '/twitterTip/setNewToken', {twitterId, tick})

export const getTokenByTickOrCA = async (tick: string) =>
  get(BACKEND_API_URL + '/twitterTip/getTokenByTickOrCA', {tick})

export const tipToUser = async (twitterId: string, targetTwitterUsername: string, tick: string, amount: number) =>
  post(BACKEND_API_URL + '/twitterTip/tipToUser', {twitterId, targetTwitterUsername, tick, amount})

/************************************  community-mini-tag  **********************************/
export const getCommunityMiniTags = async (tick: string) =>
  get(BACKEND_API_URL + '/communityMiniTag/getCommunityMiniTags', {tick})

export const getCommunityTweetsWithTag = async (communityId: string, tag: string, pages?: number, twitterId?: string) =>
  get(BACKEND_API_URL + '/curation/tagTweets', {communityId, tag, pages, twitterId})

/************************************  mindshare  **********************************/
export const getMindShareList = async (isProject: number, pageIndex?: number) =>
  get(BACKEND_API_URL + '/mindShare/getTopUsersWithHistory', { isProject, pageIndex })

export const searchMindShareByUsername = async (username: string) =>
  get(BACKEND_API_URL + '/mindShare/searchByUsername', { username })


/************************************  predict  **********************************/
export const getUserPredictVP = async (twitterId: string, tick: string) =>
  get(BACKEND_API_URL +'/predict/getUserPredictVP', {twitterId, tick}) 

export const getPredictBattleData = async (tick: string, twitterId?: string, pageIndex?: number) =>
  get(BACKEND_API_URL + '/predict/getPredictBattleData', { tick, twitterId, pageIndex })

export const getAggPredictBattleData = async (type: number, pageIndex?: number)=>
  get(BACKEND_API_URL + '/predict/getAggPredictBattleData', { type, pageIndex })

export const getPredictEventData = async (tick: string, twitterId?: string, pageIndex?: number) =>
  get(BACKEND_API_URL +'/predict/getPredictEventData', { tick, twitterId, pageIndex })

export const getAggPredictEventData = async (type: number, pageIndex?: number)=>
  get(BACKEND_API_URL + '/predict/getAggPredictEventData', { type, pageIndex })

export const getTweetCurations = async (tweetAId: string, tweetBId: string) =>
  get(BACKEND_API_URL + '/predict/getTweetCurations', { tweetAId, tweetBId })

export const getMarket = async (marketAddr: string, twitterId?: string | undefined | null) =>
  get(BACKEND_API_URL + '/predict/getMarket', { marketAddr, twitterId })

// 获取真实事件预测市场数据
export const getEventMarket = async (marketAddr: string, twitterId?: string | undefined | null) =>
  get(BACKEND_API_URL + '/predict/getEventMarket', { marketAddr, twitterId })

export const preCreateFPMMMarket = async (twitterId: string, tick: string, title: string, tweetIdA: string, tweetIdB: string) =>
  post(BACKEND_API_URL + '/predict/preCreateFPMMMarket', { twitterId, tick, title, tweetIdA, tweetIdB })

export const createFPMMMarket = async (twitterId: string, questionId: string, txHash: string) =>
  post(BACKEND_API_URL + '/predict/createFPMMMarket', { twitterId, questionId, txHash })

export type PreCreateFPMMMarketEventParams = {
  twitterId: string
  tick: string
  title: string
  text: string
  outcomes?: string[]
  distributionHint?: number[]
  /** 赛事标签: 2026FWC-KO-R32-CODE1-CODE2, 2026FWC-Champion 等 */
  eventTag?: string
}

export type PreCreateFPMMMarketEventResponse = {
  questionId: string
  needOP: number
  feePath?: string[] | string
  outcomeCount: number
  distributionHint: number[]
  feeDexVersion: number
  feeQuoteTarget: `0x${string}`
  feePoolId: `0x${string}`
  factoryAddress: `0x${string}`
}

export const preCreateFPMMMarketEvent = async (params: PreCreateFPMMMarketEventParams) =>
  post(BACKEND_API_URL + '/predict/preCreateEventFPMMMarket', params) as Promise<PreCreateFPMMMarketEventResponse>

export const checkWorldCupMatchCreatable = async (tick: string, teamA: string, teamB: string) =>
  get(BACKEND_API_URL + '/predict/checkWorldCupMatchCreatable', { tick, teamA, teamB })

export const checkKnockoutMatchCreatable = async (tick: string, fixtureId: string) =>
  get(BACKEND_API_URL + '/predict/checkKnockoutMatchCreatable', { tick, fixtureId })

export const checkWorldCupChampionCreatable = async (tick: string) =>
  get(BACKEND_API_URL + '/predict/checkWorldCupChampionCreatable', { tick })

export const createFPMMMarketForEvent = async (twitterId: string, questionId: string, txHash: string) =>
  post(BACKEND_API_URL + '/predict/createEventFPMMMarket', { twitterId, questionId, txHash })

export const getUserJoinedMarkets = async (twitterId: string, ethAddr: string, pageIndex: number) =>
  post(BACKEND_API_URL + '/predict/getUserJoinedMarkets', { twitterId, ethAddr, pageIndex })

export const getUserJoinedEventMarkets = async (twitterId: string, ethAddr: string, pageIndex: number) =>
  post(BACKEND_API_URL + '/predict/getUserJoinedEventMarkets', { twitterId, ethAddr, pageIndex })

export const newParticipation = async (twitterId: string, ethAddr: string, marketAddr: string, type?: string) =>
  post(BACKEND_API_URL + '/predict/newParticipation', { twitterId, ethAddr, marketAddr, type })

export const getFPMMTradeList = async (marketAddr: string, pageIndex?: number) =>
  get(BACKEND_API_URL + '/predict/getFPMMTrades', { marketAddr, pageIndex })

export const getFPMMKlineData = async (
  fpmm: string,
  timestamp: number | undefined,
  isNew: boolean,
  outcomeIndex = 0
) =>
  get(BACKEND_API_URL + '/predict/getFPMMTradeData', { fpmm, timestamp, isNew, outcomeIndex })

export const getFPMMKlineDataBatch = async (
  fpmm: string,
  timestamp: number | undefined,
  isNew: boolean,
  outcomeIndexes: number[]
) =>
  get(BACKEND_API_URL + '/predict/getFPMMTradeData', {
    fpmm,
    timestamp,
    isNew,
    outcomeIndexes: outcomeIndexes.join(','),
  })

export const getFPMMUserHoldings = async (marketAddr: string, positionAID: string, positionBID: string, pageIndex?: number) =>
  get(BACKEND_API_URL + '/predict/userHoldings', { marketAddr, positionAID, positionBID, pageIndex })

export const voteEventPrediction = async (
  twitterId: string,
  marketAddr: string,
  voteResult?: number,
  voteVp?: number,
  outcomeIndex?: number
) =>
  post(BACKEND_API_URL + '/predict/voteEventPrediction', { twitterId, marketAddr, voteResult, voteVp, outcomeIndex })

export const getMarketVoteList = async (marketAddr: string, pageIndex?: number) =>
  get(BACKEND_API_URL + '/predict/getMarketVoteList', { marketAddr, pageIndex })

export const getMyPredictRewards = async (twitterId: string) =>
  get(BACKEND_API_URL + '/predict/userPredictRewards', { twitterId })

export const getMyUnclaimablePredictRewards = async (twitterId: string) =>
  get(BACKEND_API_URL + '/predict/userUnclaimablePredictRewards', { twitterId })

export const getClaimedRewards = async (twitterId: string) =>
  get(BACKEND_API_URL + '/rewards/claimed', { twitterId })

export type RewardCategory = 'all' | 'social' | 'nft_holding' | 'index_pool' | 'staking'
export type RewardPeriod = 'all' | '1d' | '7d' | '30d'

export const getRewardLeaderboard = async (
  category: RewardCategory = 'all',
  period: RewardPeriod = 'all',
  page = 0,
  size = 30,
) => publicRead('/rewards/leaderboard', { category, period, page, size })

export type PnlPeriod = '1d' | '7d' | '30d' | 'all'

export type AccountPnlPoint = {
  timestamp: string;
  capturedAt?: string;
  pnlUsd?: number;
  pnlNative?: number;
}

export type AccountPnl = {
  chainId: number;
  chain: string;
  period: PnlPeriod;
  accountId?: number;
  twitterId?: string;
  twitterUsername?: string;
  hasData: boolean;
  calculation?: 'indexed-realized-v1';
  status?: 'partial' | 'incomplete_history' | 'no_data' | 'no_wallet' | 'history_limit';
  quality?: 'partial';
  stale?: boolean;
  historyUnavailable?: boolean;
  nativeSymbol?: string;
  pnlNative?: number | null;
  volumeNative?: number;
  matchedSales?: number;
  excludedSales?: number;
  reasons?: string[];
  lastTradeAt?: string | null;
  source?: 'fomo' | 'gmgn' | 'pump' | 'tagai';
  pnlUsd?: number;
  pnlChangeUsd?: number;
  roiPercent?: number | null;
  volumeUsd?: number | null;
  winRate?: number | null;
  tradeCount?: number | null;
  sourceRank?: number | null;
  capturedAt?: string;
  historyIntervalHours?: number;
  points: AccountPnlPoint[];
}

export const getPnlLeaderboard = async (
  period: PnlPeriod = '7d',
  page = 0,
  size = 30,
) => publicRead('/pnl/leaderboard', { period, page, size })

export const getAccountPnl = async (
  period: PnlPeriod,
  identity: { accountId?: number; twitterId?: string; username?: string },
) => get(BACKEND_API_URL + '/pnl/account', { period, ...identity }) as Promise<AccountPnl>

export const getUserClaimPredictRewardSignature = async (twitterId: string, tick: string) =>
  post(BACKEND_API_URL + '/predict/getUserClaimPredictRewardSignature', { twitterId, tick })

export const setPredictOrderClaimed = async (twitterId: string, orderId: string, hash: string) =>
  post(BACKEND_API_URL + '/predict/setPredictOrderClaimed', { twitterId, orderId, hash })
