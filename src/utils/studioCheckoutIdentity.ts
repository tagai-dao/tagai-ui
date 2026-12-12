const hex = (buffer: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(buffer as ArrayBuffer), b => b.toString(16).padStart(2,'0')).join('')

export async function studioCheckoutIdentity(twitterId: string, accessToken: string): Promise<string> {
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
    signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json'},body:JSON.stringify({code,verifier})})
  const result = await identity.json().catch(() => null)
  if (!identity.ok) throw Error(result?.error || '暂时无法核对 Studio 账号，请重试。')
  if (typeof result?.id !== 'string' || !/^[1-9][0-9]{0,19}$/.test(result.id)) throw Error('账号验证响应无效，请重试。')
  return result.id
}
