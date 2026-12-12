// Redeem the browser's one-use TagAI code without exposing a desktop bearer to the page.
export const onRequestPost = async ({request}: {request: Request}) => {
  const reply = (body: object, status: number) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}})
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply({},403)
  const input = await request.json().catch(() => null) as {code?:string,verifier?:string}|null
  if (![input?.code,input?.verifier].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))) return reply({},400)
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
    return reply({id:session.account.id},200)
  } catch (error) { console.error('Studio identity exchange failed', error instanceof Error ? error.message : 'unknown'); return reply({error:'连接账号验证服务超时或失败，请重试。'},503) }
}
