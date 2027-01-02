// Run after a production build with Playwright Chromium available.
// node scripts/test-pokemon-draw-browser.cjs [dist-directory]
// All requests stay in the test. Only the built page and its assets are read,
// and the synthetic wallet rejects any transaction request.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path')
const { multicall3Abi, encodeAbiParameters, encodeFunctionResult, decodeFunctionData } = require('viem')
const token = 'a'.repeat(64),
  wallet = '0x' + 'd'.repeat(40),
  site = 'https://tagai.fun',
  core = '0x7c9028e6bc41b21343c6cbfe41b59a6ea833aa30',
  multi = '0xca11bde05977b3631167028862be2a173976ca11'
const draw = '/api/pokemon-draw',
  dir = path.resolve(process.argv[2] || 'dist'),
  status = '[role=status]'
const quote = encodeFunctionResult({
  abi: multicall3Abi,
  functionName: 'aggregate3',
  result: [[10n, 1n, 11n], [1n], [1000000000000000000n]].map((a) => ({
    success: true,
    returnData: encodeAbiParameters(
      a.map(() => ({ type: 'uint256' })),
      a,
    ),
  })),
})
async function run(browser, name) {
  let reviews = 0,
    cookie = 0,
    quotes = 0,
    signs = 0,
    unexpected = [],
    errors = []
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'zh-CN' })
  const p = await context.newPage()
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.addInitScript((wallet) => {
    localStorage.setItem(
      'accountInfo',
      JSON.stringify({ accessToken: 'qa', twitterId: 'test', ethAddr: wallet }),
    )
    window.sends = 0
    window.wallet = wallet
    window.chain = '0x38'
    window.ethereum = {
      request: async ({ method }) => {
        if (method === 'eth_accounts') return [window.wallet]
        if (method === 'eth_chainId') return window.chain
        if (method === 'wallet_switchEthereumChain') return null
        if (method === 'eth_sendTransaction') {
          window.sends++
          throw Object.assign(Error('simulated refusal'), { code: 4001 })
        }
        throw Error('unexpected ' + method)
      },
    }
  }, wallet)
  const cors = {
    'access-control-allow-origin': site,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'POST,OPTIONS,GET',
    'access-control-allow-headers': 'content-type,accesstoken',
  }
  await context.routeWebSocket(/.*/, (socket) => socket.close())
  await context.route('**/*', async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      f = url.pathname
    const reply = (json, code = 200) => r.fulfill({ json, status: code, headers: cors })
    try {
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
      if (url.origin === site && (f === draw || /^\/assets\/[\w.-]+$/.test(f)))
        return await r.fulfill({ path: path.join(dir, f === draw ? 'pokemon-draw.html' : f) })
      if (f === '/registerSW.js' || f === '/manifest.webmanifest')
        return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
      if (f === '/tagclaw/desktop/code') return reply({ code: 'b'.repeat(64) })
      if (f === '/api/studio-checkout-identity') {
        const data = req.postDataJSON()
        reviews++
        if (data.signing) {
          signs++
          if (name === 'sign-failed') return reply({ error: '授权已失效' }, 403)
          if (name === 'switch-account')
            await p.evaluate(() => {
              localStorage.removeItem('accountInfo')
              window.dispatchEvent(new StorageEvent('storage', { key: 'accountInfo' }))
            })
          if (name === 'switch-wallet') await p.evaluate(() => (window.wallet = '0x' + '4'.repeat(40)))
          if (name === 'switch-chain') await p.evaluate(() => (window.chain = '0x1'))
        }
        return reply({
          id: '17',
          ticket: data.signing ? 'c'.repeat(64) : data.ticket,
          draft: {
            accountId: '17',
            from: name === 'wrong-wallet' ? '0x' + 'e'.repeat(40) : wallet,
            kind: 'pokemonDraw',
            chainId: 56,
            expires: Date.now() + (name === 'expired' ? -100 : 300000),
          },
        })
      }
      if (f === '/api/wallet-session') {
        cookie++
        return reply({ wallet })
      }
      if (
        req.method() === 'POST' &&
        ['bsc-rpc.publicnode.com', 'bsc-dataseed.bnbchain.org', 'rpc-bsc.48.club'].includes(url.hostname)
      ) {
        const { method, params, id } = req.postDataJSON()
        let result = {
          eth_chainId: '0x38',
          eth_blockNumber: '0x123',
          eth_gasPrice: '0x123',
          eth_estimateGas: '0x5208',
          eth_getBalance: '0xde0b6b3a7640000',
        }[method]
        if (method === 'eth_call') {
          quotes++
          assert.equal(params[0].to.toLowerCase(), multi)
          assert.equal(params[1], '0x123')
          const decoded = decodeFunctionData({ abi: multicall3Abi, data: params[0].data })
          assert.equal(decoded.functionName, 'aggregate3')
          assert.deepEqual(
            decoded.args[0].map((x) => x.target.toLowerCase()),
            [core, core, multi],
          )
          if (name === 'switch-quote' && quotes === 1)
            await p.evaluate(() => {
              localStorage.removeItem('accountInfo')
              window.dispatchEvent(new StorageEvent('storage', { key: 'accountInfo' }))
            })
          result = quote
        }
        if (result === undefined) throw Error(method)
        return reply({ jsonrpc: '2.0', id, result })
      }
      throw Error('unexpected ' + url.hostname + f)
    } catch (e) {
      unexpected.push(String(e).slice(0, 120))
      await r.abort().catch(() => {})
    }
  })
  const button = p.getByRole('button', { name: /连接绑定钱包/ })
  try {
    const url =
      site +
      draw +
      '?wallet=' +
      wallet +
      (name === 'direct'
        ? ''
        : '&tagclaw=1' + (name === 'order' ? '&order=bad' : '') + (name === 'missing' ? '' : '#' + token))
    await p.goto(url, { waitUntil: 'domcontentloaded' })
    await p.waitForFunction(
      () =>
        document.querySelector('aside button')?.disabled === false &&
        !document.querySelector('[role=status]').textContent.startsWith('正在读取'),
    )
    const message = () => p.locator(status).innerText()
    assert.equal(new URL(p.url()).hash, '')
    if (['wrong-wallet', 'expired', 'missing', 'order'].includes(name)) {
      assert.equal(await button.count(), 0)
      assert.equal(quotes, 0)
    } else if (name === 'switch-quote') {
      assert.match(await message(), /账号已变化/)
      assert.equal(await button.count(), 0)
    } else {
      assert.equal(await message(), '准备就绪。')
      assert.equal(quotes, 1)
      if (name === 'direct') {
        assert.equal(cookie, 1)
        assert.equal(reviews, 0)
      } else {
        assert.equal(reviews, 1)
        await button.click()
        await p.getByRole('button', { name: /签名并抽取/ }).click()
        await p.waitForFunction(() => document.querySelector('aside button')?.disabled === false)
        assert.equal(signs, 1)
        assert.equal(await p.evaluate(() => window.sends), name === 'hosted' ? 1 : 0)
        if (name !== 'hosted') assert.equal(await p.getByRole('button', { name: /签名并抽取/ }).count(), 0)
      }
    }
    if (name !== 'direct') assert.equal(cookie, 0)
    assert.deepEqual(errors, [])
    assert.deepEqual(unexpected, [])
    console.log('PASS', name, { reviews, signs, cookie, quotes })
  } catch (e) {
    console.error(
      'FAIL',
      name,
      e.message.slice(0, 160),
      { errors, unexpected, reviews, signs, cookie, quotes },
      await p
        .locator(status)
        .innerText({ timeout: 500 })
        .catch(() => ''),
    )
    process.exitCode = 1
  } finally {
    await context.close()
  }
}
;(async () => {
  const b = await chromium.launch({ headless: true })
  try {
    for (const name of [
      'hosted',
      'direct',
      'wrong-wallet',
      'expired',
      'missing',
      'order',
      'sign-failed',
      'switch-quote',
      'switch-account',
      'switch-wallet',
      'switch-chain',
    ])
      await run(b, name)
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
