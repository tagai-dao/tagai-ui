const hex = (buffer: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(buffer as ArrayBuffer), b => b.toString(16).padStart(2,'0')).join('')

export class StudioReviewUnavailable extends Error {}

async function exchange(twitterId: string, accessToken: string, review?: {ticket: string, signing: boolean, approval?: boolean}) {
  const verifier = hex(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)))
  const response = await fetch('https://bsc-api.tagai.fun/tagclaw/desktop/code',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
    headers:{'Content-Type':'application/json',accesstoken:accessToken},
    body:JSON.stringify({twitterId,challenge})
  })
  if (!response.ok) throw Error('当前 TagAI 登录验证失败，请重新登录。')
  const body = await response.json()
  const code = (body.data ?? body).code
  if (typeof code !== 'string' || !/^[a-f0-9]{64}$/.test(code)) throw Error('未收到有效的账号验证码。')
  const identity = await fetch('/api/studio-checkout-identity',{method:'POST', redirect:'error',
    signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json'},body:JSON.stringify({code,verifier,...review})})
  const result = await identity.json().catch(() => null)
  if (review && identity.status === 503 && result?.code === 'review_unavailable')
    throw new StudioReviewUnavailable('游戏授权服务暂不可用，请稍后刷新。')
  if (!identity.ok) throw Error(result?.error || '暂时无法核对 Studio 账号，请重试。')
  if (typeof result?.id !== 'string' || !/^[1-9][0-9]{0,19}$/.test(result.id)) throw Error('账号验证响应无效，请重试。')
  return result
}

export async function studioCheckoutIdentity(twitterId: string, accessToken: string): Promise<string> {
  return (await exchange(twitterId, accessToken)).id
}

export async function walletReview(ticket: string, signing: boolean, approval = false) {
  if (!/^[a-f0-9]{64}$/.test(ticket)) throw Error('请从游戏商店重新发起请求。')
  const saved = localStorage.getItem('accountInfo')
  const account = JSON.parse(saved || 'null')
  if (!account?.accessToken || !account.twitterId) throw Error('请先登录 TagAI。')
  const review = await exchange(account.twitterId, account.accessToken, {ticket, signing, approval: approval || undefined})
  if (saved !== localStorage.getItem('accountInfo') || !review.draft ||
      review.draft.accountId !== review.id || review.draft.from !== account.ethAddr?.toLowerCase() ||
      review.draft.chainId !== 56 || !/^[a-f0-9]{64}$/.test(review.ticket)) {
    throw Error('当前游戏授权、账号或钱包不匹配。')
  }
  return review
}

// Standalone game pages also serve the original first-party game. Hosted
// TagClaw launches require a ticket even if the fragment has been cleared.
export function nativeGameReview(kind: 'pokemonMarket' | 'pokemonDraw') {
  const url = new URL(location.href)
  if (!url.searchParams.has('tagclaw')) return null
  let ticket = url.hash.slice(1)
  url.hash = ''
  history.replaceState(history.state, '', url)
  const wallet = url.searchParams.get('wallet')?.toLowerCase()
  const order = url.searchParams.get('order')
  return async (signing: boolean, step?: 'approve' | 'swap' | 'buy') => {
    const current = await walletReview(ticket, signing, signing && step === 'approve')
    const draft = current.draft
    const orderValid = kind === 'pokemonMarket'
      ? typeof order === 'string' && order.length > 0 && draft.order === order
      : order === null && draft.order === undefined
    if (draft.kind !== kind || draft.from !== wallet || !orderValid || Date.now() >= draft.expires ||
        (step === 'approve' && !draft.canApprove) || (step === 'swap' && !draft.canTrade))
      throw Error('当前游戏未获得此操作权限，请返回游戏重新授权。')
    ticket = current.ticket
  }
}
