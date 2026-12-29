import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, usePrivy, useSendTransaction, useWallets } from '@privy-io/react-auth'
import {
  createPublicClient, defineChain, formatEther, getAddress, http, isAddress, toHex,
} from 'viem'
import { bsc } from 'viem/chains'
import { acceptsGameRequest, checkPublishedRound, gameOriginForChain } from './df-origins.mjs'
import { PrivyConfig } from '@/config'
import { findConnectedEmbeddedWallet } from './embeddedWallet.mjs'
import './studio-token.css'
import { validateDraft } from './df-signing-policy.mjs'

const protocol = 'df-game-sign-v1'
// Shared Anvil test round used by the Dark Forest development client.
const rpc = 'http://127.0.0.1:8545'
const localChain = defineChain({
  id: 31337,
  name: 'Dark Forest 本地测试链',
  nativeCurrency: { name: 'Test ETH', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
})
const localClient = createPublicClient({ chain: localChain, transport: http(rpc, { batch: false }) })
const bscClient = createPublicClient({ chain: bsc, transport: http('https://bsc.publicnode.com', { batch: false }) })
function gameClient(chainId) {
  if (chainId === bsc.id) return bscClient
  if (chainId === localChain.id) return localClient
  throw Error('不支持此游戏网络。')
}
const sameAddress = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()

function parseRequest(message) {
  if (message?.protocol !== protocol || message.type !== 'request'
      || !/^[0-9a-f-]{36}$/.test(message.id) || !gameOriginForChain(message.chainId)
      || !isAddress(message.from ?? '') || !isAddress(message.to ?? '')
      || !isAddress(message.world ?? '')
      || typeof message.data !== 'string' || !/^0x(?:[0-9a-f]{2})*$/i.test(message.data)
      || message.data.length > 16000
      || typeof message.value !== 'string' || !/^0x[0-9a-f]{1,64}$/i.test(message.value))
    throw Error('签名请求无效。')
  return { ...message, from: getAddress(message.from), to: getAddress(message.to),
    world: getAddress(message.world), value: BigInt(message.value) }
}

function getAccount() {
  try { return JSON.parse(localStorage.getItem('accountInfo') || 'null') }
  catch { return null }
}

const api = 'https://bsc-api.tagai.fun'
async function authenticateAccount(draft) {
  const account = getAccount()
  if (!account?.accessToken || !account.twitterId || !sameAddress(account.ethAddr, draft.from))
    throw Error('请先在此 TagAI 站点登录与游戏一致的账号。')
  const verifier = toHex(crypto.getRandomValues(new Uint8Array(32))).slice(2)
  const challenge = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))).slice(2)
  const post = async (path, body, auth = {}) => {
    const response = await fetch(api + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw Error('TagAI 会话验证失败，请重新登录。')
    const json = await response.json()
    return json.data ?? json
  }
  const { code } = await post('/tagclaw/desktop/code', { twitterId: account.twitterId, challenge },
    { accesstoken: account.accessToken })
  const { account: verified, expiresAt } = await post('/tagclaw/desktop/exchange', { code, verifier })
  if (!verified?.id || expiresAt <= Date.now() || !sameAddress(verified.walletAddress, draft.from))
    throw Error('TagAI 验证的钱包地址与游戏账号不一致。')
  const response = await fetch(api + '/user/getUserProfile?' + new URLSearchParams({ twitterId: account.twitterId }),
    { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw Error('暂时无法查询 TagAI 钱包类型。')
  const json = await response.json()
  const profile = json.data ?? json
  if (String(profile.accountId) !== verified.id || String(profile.twitterId) !== String(account.twitterId) ||
      Number(profile.isDel) !== 0 || !sameAddress(profile.ethAddr, draft.from) ||
      String(profile.walletType) !== '1' || getAccount()?.accessToken !== account.accessToken)
    throw Error('此签名页需要与游戏账号绑定的 Privy 钱包。')
  return { token: account.accessToken }
}

function Embedded({ draft, complete, fail, check }) {
  const { ready, authenticated } = usePrivy()
  const { wallets } = useWallets()
  const { sendTransaction } = useSendTransaction()
  const [busy, setBusy] = useState(false)
  const wallet = findConnectedEmbeddedWallet(wallets, draft.from)
  async function sign() {
    if (busy || !ready || !authenticated || !wallet) return
    setBusy(true)
    try {
      check()
      const client = gameClient(draft.chainId)
      if (await client.getChainId() !== draft.chainId) throw Error('游戏 RPC 链 ID 不正确。')
      await checkPublishedRound(draft)
      await wallet.switchChain(draft.chainId)
      const label = await validateDraft(client, draft)
      if (label !== draft.label) throw Error('待签名操作已变化。')
      const nonce = await client.getTransactionCount({ address: draft.from, blockTag: 'pending' })
      if (draft.funding && draft.funding.nonce !== nonce)
        throw Error('主钱包交易已变化，请重新发起充值。')
      check()
      const { hash } = await sendTransaction({
        from: draft.from,
        to: draft.to,
        data: draft.data,
        value: draft.value,
        chainId: draft.chainId,
        nonce,
      }, {
        address: draft.from,
        sponsor: false,
        uiOptions: { showWalletUIs: true, description: draft.label },
      })
      complete(hash)
    } catch (error) {
      fail(error?.code === 4001
        ? '已取消 TagAI 签名。'
        : error?.shortMessage || error?.message || 'TagAI 签名未完成。')
    } finally { setBusy(false) }
  }
  return <>
    <button onClick={sign} disabled={busy || !ready || !authenticated || !wallet} aria-busy={busy}>
      {busy ? '正在等待签名…' : '打开 TagAI 签名框'}
    </button>
    {ready && (!authenticated || !wallet) && <p>请在此 TagAI 站点登录并解锁对应的 Privy 钱包。</p>}
  </>
}

function Review() {
  const [draft, setDraft] = useState(null)
  const [account, setAccount] = useState(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const pending = useRef(null)
  useEffect(() => {
    function receive(event) {
      if (!window.opener || event.source !== window.opener || event.data?.protocol !== protocol ||
          !acceptsGameRequest(event.origin, event.data.chainId)) return
      const gameOrigin = event.origin
      const id = event.data.id
      try {
        if (pending.current === id) return
        if (pending.current) throw Error('请先完成上一笔交易。')
        const next = parseRequest(event.data)
        pending.current = next.id
        setAccount(null)
        setError('')
        setDraft(next)
        window.opener.postMessage({ protocol, id, type: 'accepted' }, gameOrigin)
      } catch (error) {
        window.opener.postMessage({ protocol, id, type: 'error', error: error.message }, gameOrigin)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  async function verify() {
    setChecking(true)
    setError('')
    try {
      const client = gameClient(draft.chainId)
      if (await client.getChainId() !== draft.chainId) throw Error('游戏 RPC 链 ID 不正确。')
      await checkPublishedRound(draft)
      const authenticated = await authenticateAccount(draft)
      setAccount({ ...authenticated, label: await validateDraft(client, draft) })
    }
    catch (error) { setError(error.message) }
    finally { setChecking(false) }
  }
  useEffect(() => { if (draft) void verify() }, [draft])
  function check() {
    if (!window.opener || window.opener.closed || pending.current !== draft.id ||
        getAccount()?.accessToken !== account.token || !sameAddress(getAccount()?.ethAddr, draft.from))
      throw Error('游戏窗口或登录状态已变化，请重新发起签名。')
  }
  function finish(result) {
    if (pending.current !== draft.id) return
    window.opener?.postMessage({ protocol, id: draft.id, ...result }, gameOriginForChain(draft.chainId))
    pending.current = null
    setAccount(null)
    setDraft(null)
  }
  function complete(hash) {
    if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error('钱包没有返回交易哈希。')
    finish({ type: 'result', hash })
  }
  function fail(error) {
    finish({ type: 'error', error })
  }
  if (!window.opener) return <p role="alert">请从Dark Forest 游戏页面发起签名。</p>
  if (!draft) return <p>正在等待 Dark Forest 提交下一笔签名请求。</p>
  const chain = gameClient(draft.chainId).chain
  return <>
    <h1>{account?.label || '确认 Dark Forest 交易'}</h1>
    <p>网络 · {chain.name}（{draft.chainId}）</p>
    <p>钱包 · <code>{draft.from}</code></p>
    <p>{draft.data === '0x' ? '收款代理' : '目标'} · <code>{draft.to}</code></p>
    <p>金额 · {formatEther(draft.value)} {chain.nativeCurrency.symbol}</p>
    {draft.funding && <p>请核对游戏中显示的本机代理地址。确认后将从上方主钱包转出 {formatEther(draft.value)} {chain.nativeCurrency.symbol}，另付网络手续费。转账完成后还需单独确认绑定或注册。</p>}
    {checking && <p role="status">正在核对 TagAI 账号与钱包类型…</p>}
    {error && <>
      <p role="alert">{error}</p>
      <p><a href="/bsc/account/login" target="_blank" rel="noopener">登录 TagAI</a></p>
      <button onClick={verify} disabled={checking}>重新核对账号</button>
    </>}
    {account && <PrivyProvider appId={PrivyConfig.appId} clientId={PrivyConfig.clientId}
      config={{ defaultChain: chain, supportedChains: [chain],
        embeddedWallets: { showWalletUIs: true, ethereum: { createOnLogin: 'off' } } }}>
      <Embedded draft={{ ...draft, label: account.label }} check={check} complete={complete} fail={fail} />
    </PrivyProvider>}
  </>
}

createRoot(document.getElementById('review')).render(<Review />)
