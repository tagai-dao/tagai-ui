import { invalidTick } from './creationTick'
import { isAddress, parseEther, zeroAddress, type Address } from 'viem'
import { validateIndexConfig } from './v13/index-config'

const limits = {
  tick: 32,
  logoUrl: 2048,
  desc: 1024,
  indexName: 64,
  indexSymbol: 16,
  assets: 240,
  weights: 32,
  basketFee: 3,
  creatorShare: 4,
  ownership: 3,
  initialBuy: 84,
  tradeReward: 4,
}
const invalid = () => new Error('发行草稿无效，请返回 Studio 检查参数。')
function integer(value: string) {
  if (!/^\d+$/.test(value)) throw invalid()
  return Number(value)
}

export function parseStudioToken(encoded: string, now = Date.now()) {
  if (!/^[\w-]{1,20000}$/.test(encoded)) throw invalid()
  const bytes = Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  if (
    !payload ||
    payload.v !== 1 ||
    payload.chainId !== 56 ||
    payload.version !== 19 ||
    Object.keys(payload).length !== (payload.bridge ? 8 : 7) ||
    (payload.bridge &&
      (!Number.isInteger(payload.bridge.port) ||
        payload.bridge.port < 1024 ||
        payload.bridge.port > 65535 ||
        typeof payload.bridge.nonce !== 'string' ||
        !/^[a-f0-9]{64}$/.test(payload.bridge.nonce) ||
        Object.keys(payload.bridge).length !== 2)) ||
    typeof payload.accountId !== 'string' ||
    !/^[1-9]\d{0,19}$/.test(payload.accountId) ||
    !isAddress(payload.from) ||
    payload.from === zeroAddress ||
    !Number.isSafeInteger(payload.expires) ||
    payload.expires <= now ||
    payload.expires > now + 600000
  )
    throw invalid()
  const f: Record<keyof typeof limits, string> = payload.fields
  if (!f || Object.keys(f).length !== Object.keys(limits).length) throw invalid()
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    if (typeof f[key] !== 'string' || !f[key] || f[key].trim() !== f[key] || f[key].length > limits[key])
      throw invalid()
  }
  const logo = new URL(f.logoUrl)
  if (
    invalidTick.includes(f.tick.toLowerCase()) ||
    logo.protocol !== 'https:' ||
    logo.username ||
    logo.password ||
    !/^(?!\d+$)[A-Za-z0-9\u4e00-\u9fa5_]{1,16}$/.test(f.tick) ||
    new TextEncoder().encode(f.tick).length > 16 ||
    !['yes', 'no'].includes(f.ownership) ||
    !/^\d{1,59}(?:\.\d{1,18})?$/.test(f.initialBuy)
  )
    throw invalid()
  const indexConfig = {
    name: f.indexName,
    symbol: f.indexSymbol,
    constituentAssets: f.assets.split(',').map((s) => s.trim() as Address),
    targetWeights: f.weights.split(',').map((s) => integer(s.trim())),
    basketFeeBps: integer(f.basketFee),
    creatorShareBps: integer(f.creatorShare),
    retainCommunityOwnership: f.ownership === 'yes',
  }
  validateIndexConfig(indexConfig)
  return {
    accountId: String(payload.accountId),
    port: payload.bridge?.port as number | undefined,
    from: payload.from.toLowerCase() as Address,
    expires: Number(payload.expires),
    tick: f.tick,
    desc: f.desc,
    logoUrl: f.logoUrl,
    indexConfig,
    tradeRewardRatioBps: integer(f.tradeReward),
    initialWei: parseEther(f.initialBuy),
  }
}

export async function checkStudioWallet(
  draft: ReturnType<typeof parseStudioToken>,
  id: string,
  address: string,
  provider: { request: (args: { method: string }) => Promise<unknown> },
) {
  if (id !== draft.accountId || address?.toLowerCase() !== draft.from)
    throw Error('请使用与 Studio 一致的 TagAI 账号和钱包。')
  const chain = await provider.request({ method: 'eth_chainId' })
  const accounts = await provider.request({ method: 'eth_accounts' })
  if (
    Number(chain) !== 56 ||
    !Array.isArray(accounts) ||
    accounts[0]?.toLowerCase() !== draft.from ||
    Date.now() >= draft.expires
  )
    throw Error('草稿已过期，或 Privy 钱包、BSC 网络与 Studio 不符。')
}
