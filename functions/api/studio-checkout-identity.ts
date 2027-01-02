// Redeem the browser's one-use TagAI code without exposing a desktop bearer to the page.
export const onRequestPost = async ({request}: {request: Request}) => {
  const reply = (body: object, status: number) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}})
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply({},403)
  const input = await request.json().catch(() => null) as {code?:string,verifier?:string,ticket?:string,signing?:boolean,approval?:boolean}|null
  if (![input?.code,input?.verifier].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))) return reply({},400)
  const walletReview = input?.ticket !== undefined
  if (walletReview && (typeof input?.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(input.ticket) || typeof input.signing !== 'boolean' ||
      (input.approval !== undefined && (input.approval !== true || !input.signing))))
    return reply({error:'钱包请求无效'},400)
  const api = 'https://bsc-api.tagai.fun/tagclaw/desktop'
  try {
    const exchange = await fetch(api+'/exchange',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({code:input!.code,verifier:input!.verifier})})
    if (!exchange.ok) return reply({error:exchange.status === 401 ? '登录验证码已失效，请重新核对账号。' : '账号交换服务暂不可用（HTTP '+exchange.status+'）。'},exchange.status === 401 ? 401 : 503)
    const body = await exchange.json() as any
    const session = body.data ?? body
    if (!/^[a-f0-9]{64}$/.test(session.token ?? '')) return reply({error:'账号交换返回格式无效。'},503)
    const revoked = await fetch(api+'/session',{method:'DELETE',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+session.token}})
    if (!revoked.ok || typeof session.account?.id !== 'string' || !/^[1-9][0-9]{0,19}$/.test(session.account.id)) return reply({error:'账号核对失败（会话清理 HTTP '+revoked.status+'）。'},503)
    if (!walletReview) return reply({id:session.account.id},200)

    const { id, walletAddress } = session.account
    if (typeof walletAddress !== 'string' || !/^0x[a-f0-9]{40}$/i.test(walletAddress))
      return reply({error:'当前账号未绑定有效钱包'},403)
    const wallet = walletAddress.toLowerCase()
    // Pages production uses a compatibility date that rejects redirect: 'error'
    // before dispatch. Keep tickets on this origin and reject every non-2xx.
    const unavailable = () => reply({code:'review_unavailable',error:'游戏授权服务暂不可用，请稍后刷新。'},503)
    const review = await fetch('https://play.tagclaw.com/_play/wallet-review', {
      method:'POST', redirect:'manual', signal:AbortSignal.timeout(6000),
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({accountId:id, wallet, ticket:input!.ticket, signing:input!.signing, approval:input!.approval})
    }).catch(() => null)
    if (!review || review.status >= 500 || review.status === 429 || (review.status >= 300 && review.status < 400))
      return unavailable()
    if (!review.ok) return reply({error:'当前游戏版本或钱包授权已失效，请重新进入游戏。'},403)
    const result = await review.json().catch(() => null) as any
    if (!result) return unavailable()
    const required = new Map([['item','itemPayment'], ['market','nftPurchase'], ['draw','nftDraw'],
      ['pokemonDraw','nftDraw'], ['pokemonMarket','nftPurchase']])
    const direct = ['nativePayment','nftPurchase','nftSell','nftMint','nftTransfer',
      'erc20Approve','erc20Trade','erc20Transfer','nutbox','tagai']
    const kind = result?.draft?.kind
    const permission = result?.draft?.direct === true
      ? (direct.includes(kind) ? kind : undefined)
      : required.get(kind)
    if (input!.approval && result?.draft?.canApprove !== true) return reply({error:'缺少代币授权权限'},403)
    if (!permission || result?.permission !== permission || result?.draft?.accountId !== id || result.draft.from !== wallet || result.draft.chainId !== 56 ||
        typeof result.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(result.ticket) ||
        !Number.isSafeInteger(result.draft.expires) || result.draft.expires <= Date.now() ||
        (input!.signing && result.ticket === input!.ticket) || !/^[a-f0-9]{64}$/.test(result.draft.gameId) ||
        !/^[a-f0-9]{64}$/.test(result.draft.version))
      return reply({error:'无法确认游戏、版本或钱包。'},403)
    return reply({id, draft:result.draft, ticket:result.ticket},200)
  } catch (error) { console.error('Studio identity exchange failed', error instanceof Error ? error.message : 'unknown'); return reply({error:'连接账号验证服务超时或失败，请重试。'},503) }
}
