import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, usePrivy, useSendTransaction, useWallets } from '@privy-io/react-auth'
import { createPublicClient, fallback, formatEther, http } from 'viem'
import { customBsc } from '@/utils/privy'
import { PrivyConfig } from '@/config'
import { parseStudioToken, checkStudioWallet } from '@/utils/studioToken'
import { studioCheckoutIdentity } from '@/utils/studioCheckoutIdentity'
import { manualChallenge, notifyStudio, queueIssue } from '@/utils/studioTokenReturn'
import { confirmIssue, simulate } from '@/utils/studioTokenSimulation'
import { findConnectedEmbeddedWallet } from './embeddedWallet.mjs'
import './studio-token.css'

// This entry deliberately never mounts AuthLoading, Layout or wallet binding logic.
function Review({ draft, encoded }) {
  const { sendTransaction } = useSendTransaction()
  const lock = useRef(false)
  const [progress, setProgress] = useState('')
  const [manual,setManual] = useState(null)
  const [tx, setTx] = useState('')
  const [approved, setApproved] = useState(false)
  const { ready, authenticated } = usePrivy()
  const { wallets, ready: walletReady } = useWallets()
  const wallet = findConnectedEmbeddedWallet(wallets, draft.from)
  const [status, setStatus] = useState({})
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true,
      provider
    const invalidate = () => {
      active = false
      setStatus({ error: '账号、网络或有效期已变化，请重新核对。' })
    }
    const storage = (event) => {
      if (!event.key || event.key === 'accountInfo') invalidate()
    }
    const timeout = setTimeout(() => {
      if (active) {
        active = false
        setStatus({ error: '核对超时，请确认 TagAI 登录状态和网络后重试。' })
      }
    }, 60000)
    const timer = setTimeout(invalidate, Math.max(0, draft.expires - Date.now()))
    window.addEventListener('storage', storage)
    setApproved(false)
    setStatus({})
    async function verify() {
      if (!ready || !walletReady) return
      const saved = localStorage.getItem('accountInfo')
      const account = JSON.parse(saved || 'null')
      if (!authenticated || !wallet || !account?.accessToken || account.ethAddr?.toLowerCase() !== draft.from)
        throw Error('请先在 TagAI 登录 Studio 使用的账号，确认已绑定同一 Privy 钱包，再重试。')
      const id = await studioCheckoutIdentity(account.twitterId, account.accessToken)
      if (!active) return
      const current = await wallet.getEthereumProvider()
      if (!active) return
      provider = current
      provider.on?.('chainChanged', invalidate)
      provider.on?.('accountsChanged', invalidate)
      await checkStudioWallet(draft, id, account.ethAddr, provider)
      if (!active) return
      const client = createPublicClient({
        chain: customBsc,
        transport: fallback(customBsc.rpcUrls.default.http.map((url) => http(url))),
      })
      const result = await simulate(draft, client).catch(() => {
        throw Error('链上模拟未通过，请核对可选资产、奖励比例、余额和网络后重试。')
      })
      await checkStudioWallet(draft, id, account.ethAddr, provider)
      if (saved !== localStorage.getItem('accountInfo')) throw Error('账号已切换，请重新核对。')
      const authorize = async () => {
        if (!active || localStorage.getItem('accountInfo') !== saved) throw Error()
        const currentId = await studioCheckoutIdentity(account.twitterId, account.accessToken)
        await checkStudioWallet(draft, currentId, account.ethAddr, provider)
        if (!active || localStorage.getItem('accountInfo') !== saved) throw Error()
      }
      if (active) setStatus({ result, client, authorize, saved })
    }
    verify()
      .catch((error) => {
        if (active) setStatus({ error: error.message })
      })
      .finally(() => {
        if (ready && walletReady) clearTimeout(timeout)
      })
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(timeout)
      window.removeEventListener('storage', storage)
      provider?.removeListener?.('chainChanged', invalidate)
      provider?.removeListener?.('accountsChanged', invalidate)
    }
  }, [ready, authenticated, walletReady, wallet, draft, retry])
  async function issue() {
    if (lock.current || !approved || !draft.port || !status.result) return
    lock.current = true
    const { result, client, authorize, saved } = status
    let reserved = false
    setProgress('正在复核发行费用与账号，请保持原项目打开。')
    try {
      const hash = await confirmIssue(draft, result, {
        client,
        authorize,
        reserve: async (token) => {
          try {
            await notifyStudio(draft.port, encoded, 'reserve', token)
          } catch (error) {
            if (!(error instanceof TypeError || error.name === 'TimeoutError')) throw error
            const challenge = await manualChallenge(encoded, token)
            setProgress('本地连接受限。将核对码粘贴到原项目「游戏代币 → 手动核对」，再填回确认码。发行后请复制交易哈希回 Studio 核验。')
            await new Promise(resolve => setManual({ ...challenge, resolve }))
            setManual(null)
          }
          reserved = true
          setProgress('请在 Privy 钱包内核对交易。')
        },
        send: sendTransaction,
      })
      setTx(hash)
      try { sessionStorage.setItem('studio:submitted',hash) } catch {}
      setProgress('交易已提交，等待 BSC 确认。请勿重复发行。')
      let register
      try {
        register = queueIssue(draft, hash)
      } catch {}
      await notifyStudio(draft.port, encoded, 'submitted', result.token, hash).catch(() => {})
      const receipt = await client.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 120000 })
      if (receipt.transactionHash.toLowerCase() !== hash.toLowerCase() || receipt.status !== 'success') {
        setProgress('交易已被替换或执行失败，请检查钱包记录。')
        return
      }
      setProgress('链上交易已确认，正在核验项目并登记代币资料。')
      const [linked, registered] = await Promise.allSettled([
        notifyStudio(draft.port, encoded, 'complete', result.token, hash),
        register ? register(saved) : Promise.reject(),
      ])
      setProgress(
        (linked.status === 'fulfilled'
          ? 'Studio 已核验并关联项目。'
          : '自动关联未完成，请将下方哈希带回原项目核验。') +
          (registered.status === 'fulfilled' ? 'TagAI 已登记代币资料。' : 'TagAI 登记待核实，请勿重新发行。'),
      )
    } catch {
      if (reserved)
        setProgress(
          '确认已取消或结果未知，请检查钱包记录。如已提交，请使用交易哈希在 Studio 核验，切勿重复发行。',
        )
      else {
        lock.current = false
        setProgress('')
        setStatus({ error: '未进入钱包。请检查原项目、账号、费用及浏览器本地网络权限。' })
      }
    }
  }
  const { indexConfig: c } = draft
  const { result, error } = status
  return (
    <>
      <small>TagClaw Studio · BNB Chain (56) · V19</small>
      <h1>核对发行草稿 · {draft.tick}</h1>
      <p>请对照 Studio 核实以下内容。核对和模拟不会发行代币或绑定钱包。请勿转发此页面的链接。</p>
      {manual && <form onSubmit={e => {
        e.preventDefault()
        if (manual.verify(e.currentTarget.elements.proof.value.trim())) manual.resolve()
        else setProgress('确认码不匹配，请核对原项目。')
      }}>
        <code style={{overflowWrap:'anywhere'}}>{manual.code}</code>
        <input name="proof" placeholder="Studio 确认码" required />
        <button>复核账号并继续到钱包</button>
      </form>}
      <dl>
        <dt>预期账号</dt>
        <dd>
          #{draft.accountId} · {draft.from}
        </dd>
        <dt>简介</dt>
        <dd>{draft.desc}</dd>
        <dt>Logo</dt>
        <dd>{draft.logoUrl}</dd>
        <dt>指数</dt>
        <dd>
          {c.name} · {c.symbol}
        </dd>
        <dt>成分与权重</dt>
        <dd>
          {c.constituentAssets.map((a, i) => (
            <div key={a}>
              {a} · {c.targetWeights[i] / 100}%
            </div>
          ))}
        </dd>
        <dt>篮子费率</dt>
        <dd>{c.basketFeeBps / 100}%</dd>
        <dt>可分配部分的创作者分成</dt>
        <dd>{c.creatorShareBps / 100}%</dd>
        <dt>交易奖励</dt>
        <dd>{draft.tradeRewardRatioBps / 100}%</dd>
        <dt>社区管理权</dt>
        <dd>{c.retainCommunityOwnership ? '保留' : '永久放弃'}</dd>
        <dt>首购</dt>
        <dd>{formatEther(draft.initialWei)} BNB</dd>
      </dl>
      <section role="status">
        {progress ? (
          <>
            <p>{progress}</p>
            {tx && <code>{tx}</code>}
          </>
        ) : error ? (
          <>
            {error} <button onClick={() => setRetry(retry + 1)}>重新核对</button>
          </>
        ) : result ? (
          <>
            <strong>账号与钱包一致 · 区块 {result.block} 模拟通过</strong>
            <p>发行合约 {result.pump}</p>
            <p>
              发行费用 {formatEther(result.fee)} BNB · 含首购合计 {formatEther(result.fee + draft.initialWei)}{' '}
              BNB，另需 Gas。
            </p>
            {draft.port ? (
              <>
                <p>预计代币地址 {result.token}</p>
                <label>
                  <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                  我已核对总额和参数，确认{c.retainCommunityOwnership ? '保留' : '永久放弃'}
                  社区管理权，发行成功后关联原项目。
                </label>
                <p>如浏览器提示，请允许访问本机的 TagClaw Studio。</p>
                <button disabled={!approved} onClick={issue}>
                  前往 Privy 确认发行
                </button>
              </>
            ) : (
              <p>此链接仅供核对。如需发行，请从新版 Studio 打开。</p>
            )}
          </>
        ) : (
          '正在核对 TagAI 账号、Privy 钱包和链上参数…'
        )}
      </section>
    </>
  )
}

export function mount(encoded) {
  const target = document.getElementById('review')
  if (!encoded) {
    const hash = sessionStorage.getItem('studio:submitted')
    if (/^0x[0-9a-f]{64}$/i.test(hash)) {
      target.textContent = '此标签页的发行交易已提交。请返回原项目核验，不要重复发行。交易哈希 ' + hash
      return
    }
  } else {
    try { sessionStorage.removeItem('studio:submitted') } catch {}
  }
  let draft
  try {
    draft = parseStudioToken(encoded)
  } catch {
    target.textContent = '草稿无效或已过期。请在 Studio 检查参数后重新打开。'
    return
  }
  createRoot(target).render(
    <PrivyProvider
      appId={PrivyConfig.appId}
      clientId={PrivyConfig.clientId}
      config={{
        embeddedWallets: { showWalletUIs: true, ethereum: { createOnLogin: 'off' } },
        defaultChain: customBsc,
        supportedChains: [customBsc],
      }}
    >
      <Review draft={draft} encoded={encoded} />
    </PrivyProvider>,
  )
}
