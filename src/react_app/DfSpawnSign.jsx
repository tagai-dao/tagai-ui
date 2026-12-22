import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, usePrivy, useSignTransaction, useWallets } from '@privy-io/react-auth'
import {
  createPublicClient, decodeFunctionData, defineChain, getAddress, http,
  isAddress, keccak256, padHex, parseAbi, recoverTransactionAddress, parseTransaction, toHex,
} from 'viem'
import { PrivyConfig } from '@/config'
import { findConnectedEmbeddedWallet } from './embeddedWallet.mjs'
import './studio-token.css'
import gameCalls from './df-game-calls.json'

const protocol = 'df-game-sign-v1'
const gameOrigin = import.meta.env.VITE_DF_SPAWN_GAME_ORIGIN
const expectedWorld = import.meta.env.VITE_DF_SPAWN_WORLD
const rpc = import.meta.env.VITE_DF_SPAWN_RPC
const enabled = /^http:\/\/127\.0\.0\.1:\d+$/.test(gameOrigin)
  && /^http:\/\/127\.0\.0\.1:\d+$/.test(rpc)
  && isAddress(expectedWorld ?? '')
const chain = defineChain({
  id: 31337,
  name: 'Dark Forest 本地测试链',
  nativeCurrency: { name: 'Test ETH', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [rpc?.replace('127.0.0.1', 'localhost')] } },
})
const client = enabled ? createPublicClient({ chain, transport: http(rpc, { batch: false }) }) : null
const abi = parseAbi([
  'function df__registerPlayer(string name,address burner)',
  'function df__spawnPlayerBls(bytes proof,uint256[9] signals)',
  'function call(bytes32 resource, bytes data) payable',
  'function registerDelegation(address delegate,bytes32 control,bytes data)',
  'function unregisterDelegation(address delegate)',
  'function df__buyJunk(uint256) payable',
  'function df__buySilver(uint256,uint8,uint256,uint256) payable',
  'function df__depositArtifact(uint256,uint256)',
  'function df__withdrawArtifact(uint256,uint256)',
  'function df__createGuild(string) payable',
  'function df__inviteToGuild(address)',
  'function df__acceptInvitation(uint8)',
  'function df__applyToGuild(uint8)',
  'function df__approveApplication(address)',
  'function df__kickMember(address)',
  'function df__transferGuildLeadership(address)',
  'function df__leaveGuild()',
  'function df__disbandGuild()',
  'function df__setMemberRole(address,uint8)',
  'function df__setGrant(uint8)',
])
const assetsAbi = parseAbi([
  'function approve(address spender,uint256 amount)',
  'function mint(uint256 referrer) payable',
  'function stake(uint256 id,address beneficiary)',
  'function withdraw(uint256 id)',
  'function claimExternalRewards() payable',
  'function withdrawPoolsRewards(address[] pools) payable',
  'function buyNextNFT() payable',
  'function list(uint256,uint256)',
  'function cancel(uint256)',
  'function buy(uint256,uint256,uint256)',
])
const sameAddress = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()

function parseRequest(message) {
  if (!enabled || message?.protocol !== protocol || message.type !== 'request'
      || !/^[0-9a-f-]{36}$/.test(message.id) || message.chainId !== chain.id
      || !isAddress(message.from ?? '') || !isAddress(message.to ?? '')
      || !sameAddress(message.world, expectedWorld)
      || typeof message.data !== 'string' || !/^0x(?:[0-9a-f]{2})*$/i.test(message.data)
      || message.data.length > 16000
      || typeof message.value !== 'string' || !/^0x[0-9a-f]{1,64}$/i.test(message.value))
    throw Error('当前请求不属于已配置的 Dark Forest 本地测试局。')
  return { ...message, from: getAddress(message.from), to: getAddress(message.to),
    value: BigInt(message.value) }
}

const recordAbi = parseAbi(['function getRecord(bytes32,bytes32[]) view returns(bytes,bytes32,bytes)'])
const nftAbi = parseAbi([
  'function nft() view returns(address)',
  'function market() view returns(address)',
  'function ammVault() view returns(address)',
  'function portalOf(address) view returns(address)',
  'function paymentToken() view returns(address)',
  'function communityToken() view returns(address)',
  'function nativePrice() view returns(uint256)',
  'function quoteNormalNativeFee() view returns(uint256)',
])
const controlAbi = parseAbi(['function world() view returns(address)', 'function grants(address) view returns(address,uint64)'])
const controlId = '0x7379646600000000000000000000000042726f7773657253657373696f6e0000'
const systemsTable = '0x7462776f726c6400000000000000000053797374656d73000000000000000000'
const delegationTable = '0x7462776f726c640000000000000000005573657244656c65676174696f6e436f'
const scoreTable = '0x7462646600000000000000000000000044465853746172436f6e666967000000'
const passTable = '0x7462646600000000000000000000000047616d65506173734e46540000000000'
const artifactTable = '0x7462646600000000000000000000000041727469666163744e46540000000000'
const multicallAddress = '0xcA11bde05977b3631167028862bE2a173976CA11'
const multicallHash = '0xd5c15df687b16f2ff992fc8d767b4216323184a2bbc6ee2f9c398c318e770891'

async function validateDraft(draft) {
  if (sameAddress(draft.to, expectedWorld)) {
    const { functionName, args } = decodeFunctionData({ abi, data: draft.data })
    if (functionName === 'call') {
      const operation = gameCalls[args[0]]?.[args[1].slice(0, 10)]
      if (!operation) throw Error('此游戏操作尚未接入 TagAI 签名。')
      return operation
    }
    const paid = {
      df__buyJunk: '购买垃圾额度',
      df__buySilver: '购买银',
      df__createGuild: '创建公会',
    }
    if (Object.hasOwn(paid, functionName)) return paid[functionName]
    if (draft.value !== 0n) throw Error('此操作不应附带原生币。')
    const gameActions = {
      df__depositArtifact: '存入神器', df__withdrawArtifact: '取出神器',
      df__inviteToGuild: '邀请加入公会', df__acceptInvitation: '接受公会邀请',
      df__applyToGuild: '申请加入公会', df__approveApplication: '批准公会申请',
      df__kickMember: '移除公会成员', df__transferGuildLeadership: '移交公会会长',
      df__leaveGuild: '退出公会', df__disbandGuild: '解散公会',
      df__setMemberRole: '调整公会成员角色', df__setGrant: '调整公会权限',
    }
    if (Object.hasOwn(gameActions, functionName)) return gameActions[functionName]
    if (functionName === 'df__registerPlayer') {
      if (!sameAddress(args[1], draft.from)) throw Error('注册钱包与 TagAI 钱包不一致。')
      return '注册 Dark Forest 玩家'
    }
    if (functionName === 'df__spawnPlayerBls') {
      if (args[0].length !== 1026 || args[1][0] === 0n) throw Error('出生证明格式无效。')
      return '确认 Dark Forest 出生'
    }
    if (functionName === 'registerDelegation') {
      const init = decodeFunctionData({ abi: parseAbi(['function authorize(address,uint64)']), data: args[2] })
      if (args[1] !== controlId || !sameAddress(init.args[0], args[0]))
        throw Error('游戏代理授权参数不匹配。')
      return '授权 Dark Forest 代理'
    }
    return '撤销 Dark Forest 代理授权'
  }

  const { number: blockNumber, timestamp } = await client.getBlock()
  const code = await client.getCode({ address: multicallAddress, blockNumber })
  if (!code || keccak256(code) !== multicallHash) throw Error('Multicall3 校验失败。')
  const fixed = { blockNumber, multicallAddress, allowFailure: false }
  const record = (table, keys = []) => ({
    address: expectedWorld, abi: recordAbi, functionName: 'getRecord', args: [table, keys],
  })
  if (draft.data === '0x' && draft.value > 0n) {
    const [[system], [delegation]] = await client.multicall({ ...fixed, contracts: [
      record(systemsTable, [controlId]),
      record(delegationTable, [padHex(draft.from), padHex(draft.to)]),
    ] })
    if (system.length !== 44 || delegation !== controlId)
      throw Error('充值地址不是本局已授权的代理钱包。')
    const address = getAddress(system.slice(0, 42))
    const [world, [delegate, expires]] = await client.multicall({ ...fixed, contracts: [
      { address, abi: controlAbi, functionName: 'world' },
      { address, abi: controlAbi, functionName: 'grants', args: [draft.from] },
    ] })
    if (!sameAddress(world, expectedWorld) || !sameAddress(delegate, draft.to) || expires <= timestamp)
      throw Error('充值地址不是本局已授权的代理钱包。')
    return '补充代理钱包测试 Gas'
  }

  const [[config], [pass], [artifact]] = await client.multicall({ ...fixed, contracts: [record(scoreTable), record(passTable), record(artifactTable)] })
  if (config.length !== 206 || pass.length !== 42) throw Error('本局矿池配置不完整。')
  const addresses = [2, 42, 122, 162].map(offset => getAddress('0x' + config.slice(offset, offset + 40)))
  const [pool, token, community, silver] = addresses
  const locker = getAddress(pass)
  const { functionName, args } = decodeFunctionData({ abi: assetsAbi, data: draft.data })
  if (functionName === 'claimExternalRewards' && sameAddress(draft.to, pool)) return '领取 Dark Forest 游戏奖励'
  if (functionName === 'withdrawPoolsRewards' && sameAddress(draft.to, community) &&
      args[0].length === 1 && sameAddress(args[0][0], pool)) return '领取 Dark Forest 社区奖励'
  if (sameAddress(draft.to, locker) && draft.value === 0n) {
    if (functionName === 'withdraw') return '取回 Dark Forest NFT'
    if (functionName === 'stake' && sameAddress(args[1], draft.from)) return '质押 Dark Forest NFT'
  }
  if (artifact.length !== 42) throw Error('本局神器配置不完整。')
  const collection = getAddress(artifact)
  const [nft, market, portal] = await client.multicall({ ...fixed, contracts: [
    { address: locker, abi: nftAbi, functionName: 'nft' },
    { address: collection, abi: nftAbi, functionName: 'market' },
    { address: collection, abi: nftAbi, functionName: 'portalOf', args: [expectedWorld] },
  ] })
  if (functionName === 'approve' && draft.value === 0n && args[1] > 0n) {
    if (sameAddress(draft.to, collection) && [portal, market].some(address => sameAddress(address, args[0]))) return '授权本局神器'
    if (sameAddress(draft.to, nft) && sameAddress(args[0], locker)) return '授权 NFT 质押'
    if (sameAddress(draft.to, token)) {
      if (sameAddress(args[0], silver)) return '授权购银代币'
      if (sameAddress(args[0], nft)) return '授权 NFT 铸造代币'
      const [marketToken, vault] = await client.multicall({ ...fixed, contracts: [
        { address: market, abi: nftAbi, functionName: 'paymentToken' },
        { address: nft, abi: nftAbi, functionName: 'ammVault' },
      ] })
      if (sameAddress(args[0], market) && sameAddress(draft.to, marketToken)) return '授权神器市场付款'
      if (sameAddress(args[0], vault)) return '授权本局 NFT 购买代币'
    }
  }
  if (sameAddress(draft.to, market) && draft.value === 0n) {
    const marketLabels = { list: '挂单出售神器', cancel: '撤销神器挂单', buy: '购买神器' }
    if (Object.hasOwn(marketLabels, functionName)) return marketLabels[functionName]
  }
  if (functionName === 'mint' && sameAddress(draft.to, nft) && args[0] === 0n) {
    const [fee] = await client.multicall({ ...fixed, contracts: [
      { address: nft, abi: nftAbi, functionName: 'nativePrice' },
    ] })
    if (draft.value === fee) return '铸造本局 NFT'
  }
  if (functionName === 'buyNextNFT') {
    const [vault] = await client.multicall({ ...fixed, contracts: [
      { address: nft, abi: nftAbi, functionName: 'ammVault' },
    ] })
    if (sameAddress(draft.to, vault)) {
      const [fee] = await client.multicall({ ...fixed, contracts: [
        { address: vault, abi: nftAbi, functionName: 'quoteNormalNativeFee' },
      ] })
      if (draft.value === fee) return '购买本局 NFT'
    }
  }
  throw Error('该交易目标或操作不属于当前 Dark Forest 测试局。')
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
  const { signTransaction } = useSignTransaction()
  const [busy, setBusy] = useState(false)
  const wallet = findConnectedEmbeddedWallet(wallets, draft.from)
  async function sign() {
    if (busy || !ready || !authenticated || !wallet) return
    setBusy(true)
    try {
      check()
      if (await client.getChainId() !== chain.id) throw Error('本地测试 RPC 链 ID 不正确。')
      await wallet.switchChain(chain.id)
      const label = await validateDraft(draft)
      if (label !== draft.label) throw Error('待签名操作已变化。')
      const input = { from: draft.from, to: draft.to, data: draft.data, value: draft.value, chainId: chain.id }
      const nonce = await client.getTransactionCount({ address: draft.from, blockTag: 'pending' })
      const gasPrice = await client.getGasPrice()
      const gas = await client.estimateGas({ account: draft.from, to: draft.to, data: draft.data, value: draft.value })
      check()
      const { signature } = await signTransaction({ ...input, nonce, gasPrice, gas }, {
        address: draft.from, uiOptions: { showWalletUIs: true, description: draft.label },
      })
      const tx = parseTransaction(signature)
      const from = await recoverTransactionAddress({ serializedTransaction: signature })
      check()
      if (!sameAddress(from, draft.from) || !sameAddress(tx.to, draft.to) || tx.chainId !== chain.id ||
          (tx.data ?? '0x').toLowerCase() !== draft.data.toLowerCase() || (tx.value ?? 0n) !== draft.value ||
          tx.nonce !== nonce || tx.gas !== gas || tx.gasPrice !== gasPrice)
        throw Error('返回的签名交易与确认内容不一致。')
      complete(await client.sendRawTransaction({ serializedTransaction: signature }))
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
      if (event.origin !== gameOrigin || event.source !== window.opener || event.data?.protocol !== protocol) return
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
      const authenticated = await authenticateAccount(draft)
      setAccount({ ...authenticated, label: await validateDraft(draft) })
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
    window.opener?.postMessage({ protocol, id: draft.id, ...result }, gameOrigin)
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
  if (!enabled || !window.opener) return <p role="alert">请从已配置的 Dark Forest 本地测试页面发起签名。</p>
  if (!draft) return <p>正在等待 Dark Forest 提交下一笔签名请求。</p>
  return <>
    <h1>{account?.label || '确认 Dark Forest 交易'}</h1>
    <p>网络 · {chain.name}（31337）</p>
    <p>钱包 · <code>{draft.from}</code></p>
    <p>目标 · <code>{draft.to}</code></p>
    <p>测试原生币 · {String(draft.value)} wei</p>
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
