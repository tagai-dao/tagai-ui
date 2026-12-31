import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { concatHex, encodeAbiParameters, encodeFunctionData, keccak256, padHex, parseAbi, parseAbiParameters, parseEther, toHex, zeroAddress, zeroHash } from 'viem'
import { validateDraft } from '../src/react_app/df-signing-policy.mjs'

const addr = number => toHex(number, { size: 20 })
const [world, player, pool, seasonToken, factory, community, silver, locker, collection, market, portal, nft, marketToken, vault] = Array.from({ length: 14 }, (_, i) => addr(i + 1))
const multicallAddress = '0xcA11bde05977b3631167028862bE2a173976CA11'
const blockNumber = 139667551n
const code = readFileSync(new URL('./fixtures/bsc-multicall3-runtime.hex', import.meta.url), 'utf8').trim()
const recordKey = name => concatHex([toHex('tb'), toHex('df'.padEnd(14, '\0')), toHex(name.padEnd(16, '\0'))])
const keys = ['DFXStarConfig', 'GamePassNFT', 'ArtifactNFT'].map(recordKey)
const callsAbi = parseAbi([
  'function approve(address,uint256)',
  'function stake(uint256,address)',
  'function withdraw(uint256)',
  'function claimExternalRewards() payable',
])

function clientFor(t, { season = true, artifacts = true } = {}) {
  const config = concatHex([pool, seasonToken, factory, community, silver, '0x0000'])
  const record = staticData => [staticData, toHex(0, { size: 32 }), '0x']
  const response = new Map([
    ['getRecord', [record(config), record(season ? locker : zeroAddress), record(artifacts ? collection : '0x')]],
    ['nft', nft], ['market', market], ['portalOf', portal],
    ['paymentToken', marketToken], ['ammVault', vault],
  ])
  return {
    getBlock: async () => ({ number: blockNumber, timestamp: 1000n }),
    getCode: t.mock.fn(async () => code),
    multicall: t.mock.fn(async request => request.contracts.every(call => call.functionName === 'getRecord')
      ? response.get('getRecord')
      : request.contracts.map(call => response.get(call.functionName))),
  }
}

const draft = (to, functionName, args = [], round = world) => ({
  from: player, to, world: round, value: 0n,
  data: encodeFunctionData({ abi: callsAbi, functionName, args }),
})

function callsOnOneSnapshot(client) {
  assert.deepEqual(client.getCode.mock.calls.map(call => call.arguments[0]), [
    { address: world, blockNumber },
    { address: multicallAddress, blockNumber },
  ])
  return client.multicall.mock.calls.map(({ arguments: [request] }) => {
    assert.equal(request.multicallAddress, multicallAddress)
    assert.equal(request.blockNumber, blockNumber)
    assert.equal(request.allowFailure, false)
    return request.contracts.map(({ address, functionName, args }) => [address, functionName, args])
  })
}

const roundReads = keys.map(key => [world, 'getRecord', [key, []]])
const artifactReads = [[collection, 'market', undefined], [collection, 'portalOf', [world]]]

test('approves the actual artifact market payment token, including a token different from the season token', async t => {
  const client = clientFor(t, { season: false })
  assert.equal(await validateDraft(client, draft(marketToken, 'approve', [market, 50n])), '授权神器市场付款')
  assert.deepEqual(callsOnOneSnapshot(client), [roundReads, artifactReads, [[market, 'paymentToken', undefined]]])
  await assert.rejects(validateDraft(clientFor(t), draft(seasonToken, 'approve', [market, 50n])), /不属于当前/)
})

test('allows NFT token ID zero without treating it as a zero token allowance', async t => {
  const client = clientFor(t, { artifacts: false })
  assert.equal(await validateDraft(client, draft(nft, 'approve', [locker, 0n])), '授权 NFT 质押')
  assert.deepEqual(callsOnOneSnapshot(client), [roundReads, [[locker, 'nft', undefined]]])
  await assert.rejects(validateDraft(clientFor(t), draft(seasonToken, 'approve', [silver, 0n])), /不属于当前/)
})

test('routes silver approval, NFT staking and rewards without querying optional market contracts', async t => {
  for (const [tx, label] of [
    [draft(seasonToken, 'approve', [silver, 50n]), '授权购银代币'],
    [draft(locker, 'stake', [0n, player]), '质押 Dark Forest NFT'],
    [draft(pool, 'claimExternalRewards'), '领取 Dark Forest 游戏奖励'],
  ]) {
    const client = clientFor(t, { artifacts: false })
    assert.equal(await validateDraft(client, tx), label)
    assert.deepEqual(callsOnOneSnapshot(client), [roundReads])
  }
})

test('stops before contract reads when Multicall3 bytecode is unverified', async t => {
  const client = clientFor(t)
  client.getCode.mock.mockImplementation(async ({ address }) =>
    address === world ? code : '0x1234')
  await assert.rejects(validateDraft(client, draft(pool, 'claimExternalRewards')), /Multicall3 校验失败/)
  assert.deepEqual(client.multicall.mock.calls, [])
})

test('reads locker and pool from the World named in the request', async t => {
  const client = clientFor(t, { artifacts: false })
  assert.equal(await validateDraft(client, draft(locker, 'withdraw', [0n])), '取回 Dark Forest NFT')
  assert.deepEqual(callsOnOneSnapshot(client)[0], roundReads)
})

test('rejects a request whose World has no contract code', async t => {
  const client = clientFor(t)
  client.getCode.mock.mockImplementation(async () => '0x')
  await assert.rejects(validateDraft(client, draft(pool, 'claimExternalRewards')), /游戏局不存在/)
  assert.deepEqual(client.multicall.mock.calls, [])
})

const proxy = addr(15)
const worldAbi = parseAbi([
  'function df__registerPlayer(string,address)',
  'function df__changeBurnerWallet(address)',
])
const worldDraft = (functionName, args, extra = {}) => ({
  from: player, to: world, world, value: 0n,
  data: encodeFunctionData({ abi: worldAbi, functionName, args }),
  ...extra,
})
const record = staticData => [staticData, toHex(0, { size: 32 }), '0x']
const playerRecord = (burner, index = 1) =>
  concatHex([burner, toHex(index, { size: 4 }), toHex(1, { size: 8 })])
const consentRecord = (owner, expires) => concatHex([owner, toHex(expires, { size: 8 })])

function burnerClient(t, { consent, profile, balance = parseEther('1'), recipientBalance = 0n,
  owner = zeroAddress, proxyPlayer = toHex(0, { size: 32 }), ended = false,
  paused = false, nonce = 4, timestamp = 1000n } = {}) {
  return {
    chain: { id: 56 },
    getBlock: t.mock.fn(async () => ({ number: blockNumber, timestamp })),
    getCode: t.mock.fn(async ({ address }) => [world, multicallAddress].includes(address) ? code : undefined),
    getTransactionCount: t.mock.fn(async () => nonce),
    getGasPrice: async () => 1000000000n,
    multicall: t.mock.fn(async request => request.contracts.map(call => {
      if (call.functionName === 'df__gameEnded') return ended
      if (call.functionName === 'getEthBalance') return call.args[0] === player ? balance : recipientBalance
      const [table, [key]] = call.args
      if (table === recordKey('BurnerConsent')) return record(consent ?? consentRecord(zeroAddress, 0))
      if (table === recordKey('Player')) return record(key === padHex(player) ?
        (profile ?? toHex(0, { size: 32 })) : proxyPlayer)
      if (table === recordKey('BurnerToPlayer')) return record(owner)
      if (table === recordKey('Ticker')) return record(toHex(Number(paused), { size: 25 }))
      throw Error('unexpected contract read')
    })),
  }
}

test('registers with the main wallet as burner without reading consent', async t => {
  const client = burnerClient(t)
  assert.equal(
    await validateDraft(client, worldDraft('df__registerPlayer', ['tagai_player', player])),
    '注册 Dark Forest 玩家',
  )
  assert.deepEqual(client.multicall.mock.calls, [])
})

test('registers with a consented proxy burner and rejects a missing consent', async t => {
  const allowed = burnerClient(t, { consent: consentRecord(player, 2000) })
  assert.equal(
    await validateDraft(allowed, worldDraft('df__registerPlayer', ['tagai_player', proxy])),
    '注册 Dark Forest 玩家',
  )
  const denied = burnerClient(t, { consent: consentRecord(player, 999) })
  await assert.rejects(
    validateDraft(denied, worldDraft('df__registerPlayer', ['tagai_player', proxy])),
    /已同意绑定的代理/,
  )
})

test('binds a consented proxy as burner and lets the main wallet revoke it', async t => {
  const client = burnerClient(t, { consent: consentRecord(player, 2000) })
  assert.equal(
    await validateDraft(client, worldDraft('df__changeBurnerWallet', [proxy])),
    '绑定 Dark Forest 代理',
  )
  assert.equal(
    await validateDraft(burnerClient(t), worldDraft('df__changeBurnerWallet', [player])),
    '撤销 Dark Forest 代理',
  )
})

test('funds a consented or already bound proxy without BrowserSession', async t => {
  const consented = burnerClient(t, { consent: consentRecord(player, 2000) })
  assert.equal(
    await validateDraft(consented, { from: player, to: proxy, world, value: 1n, data: '0x' }),
    '补充代理钱包 Gas',
  )
  const bound = burnerClient(t, { profile: playerRecord(proxy), owner: player })
  assert.equal(
    await validateDraft(bound, { from: player, to: proxy, world, value: 1n, data: '0x' }),
    '补充代理钱包 Gas',
  )
  const stranger = burnerClient(t)
  await assert.rejects(
    validateDraft(stranger, { from: player, to: proxy, world, value: 1n, data: '0x' }),
    /不是本局已授权的代理钱包/,
  )
})

// Matching fixture in Dark Forest's proxyFunding.test.ts. No real wallet or RPC.
const recipient = '0x183f1a1582B94da9382e28369D337B1EEe0967d5'
const initial = {
  from: player, to: recipient, world, data: '0x', value: parseEther('0.01'), chainId: 56,
  funding: { nonce: 4, expires: 1300, signature: '0x02ecf5f4c7db7313865ff711a275246ca46fb6985ebf5bf0c505bb926653aa5d04d89b2aab03bb7d32e4ab1a4fae955d23f8b7a11408f2942c361e20e2962de31c' },
}

test('checks the initial funding proof and both balances at one verified block', async t => {
  const client = burnerClient(t)
  assert.equal(await validateDraft(client, initial), '首次为本机代理钱包补充 Gas')
  assert.equal(client.getBlock.mock.callCount(), 1)
  assert.deepEqual(client.getCode.mock.calls.map(c => c.arguments[0]), [
    { address: world, blockNumber }, { address: multicallAddress, blockNumber }, { address: recipient, blockNumber },
  ])
  assert.equal(client.multicall.mock.callCount(), 1)
  const [{ arguments: [request] }] = client.multicall.mock.calls
  assert.equal(request.allowFailure, false)
  assert.equal(request.blockNumber, blockNumber)
  assert.equal(request.multicallAddress, multicallAddress)
  const row = (name, address) => [world, 'getRecord', [recordKey(name), address ? [padHex(address)] : []]]
  assert.deepEqual(request.contracts.map(({ address, functionName, args }) => [address, functionName, args]), [
    row('Player', player), row('BurnerConsent', recipient), row('Player', recipient), row('BurnerToPlayer', recipient),
    [world, 'df__gameEnded', undefined], row('Ticker'),
    [multicallAddress, 'getEthBalance', [player]], [multicallAddress, 'getEthBalance', [recipient]],
  ])
  assert.deepEqual(client.getTransactionCount.mock.calls[0].arguments[0], { address: player, blockTag: 'pending' })
})

test('rejects the formerly valid 0.005 BNB proof even if its nonce and expiry still match', async t => {
  const funding = { ...initial.funding, signature: '0x06049748f91a583d4d5b83aa7ff15308755b76fc52cafc440e7e17b394156b470033c8c689d1ee865ed159b9ee2346c8a5fe5fd3b264362093a49ccaa63b53961c' }
  for (const value of [parseEther('0.005'), initial.value]) {
    await assert.rejects(validateDraft(burnerClient(t), { ...initial, value, funding }), /首次充值凭证无效/)
  }
})

test('rejects unproven, modified, expired, replayed or unnecessary first transfers', async t => {
  for (const fields of [
    { funding: undefined }, { from: proxy }, { to: proxy }, { to: player }, { to: zeroAddress },
    { value: 1n }, { chainId: 31337 }, { data: '0x01' },
    { funding: { ...initial.funding, expires: 1299 } }, { funding: { ...initial.funding, signature: '0x' } },
  ]) await assert.rejects(validateDraft(burnerClient(t), { ...initial, ...fields }))
  for (const options of [
    { nonce: 5 }, { timestamp: 1300n }, { balance: 0n }, { balance: initial.value + 10n },
    { recipientBalance: parseEther('0.001') }, { owner: proxy }, { paused: true },
    { ended: true }, { profile: '0x' }, { proxyPlayer: playerRecord(player) },
  ]) await assert.rejects(validateDraft(burnerClient(t, options), initial))
  const failure = burnerClient(t)
  failure.multicall.mock.mockImplementation(async () => { throw Error('missing record') })
  await assert.rejects(validateDraft(failure, initial), /missing record/)
  const contract = burnerClient(t)
  contract.getCode.mock.mockImplementation(async () => code)
  await assert.rejects(validateDraft(contract, initial), /代理钱包/)
})

const aipro = '0xfA81C13f979f0dff4A40B68c4aba147fA0723333'
const uni = '0x1906c1d672b88cd1b9ac7593301ca990f94eae07'
const pcs = '0xd9C500DfF816a1Da21A48A732d3498Bf09dc9AEB'
const pump = '0x97f35B4631F4FFBF8050B17fAd6579D6F60A289D'
const manager = '0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b'
const keyTypes = ['(address,address,uint24,int24,address)', '(address,address,address,address,uint24,bytes32)']
const poolKeys = [
  [zeroAddress, aipro, 2500, 25, zeroAddress],
  [zeroAddress, aipro, factory, manager, 500, zeroHash],
]
const encode = (types, args) => encodeAbiParameters(parseAbiParameters(types), args)
const shopAbi = parseAbi(['function execute(bytes,bytes[],uint256) payable', 'function buyNextNFT() payable', 'function buySpecificNFT(uint256) payable'])

function shopClient(t, overrides = {}) {
  const client = clientFor(t, { artifacts: false })
  const fields = {
    createdTokens: true, listed: false, listingPending: false,
    v4PoolId: keccak256(encode(keyTypes[1], [poolKeys[1]])),
    quoteExactInputSingle: [1000n, 300n], nft, ammVault: vault,
    collection: nft, active: true, communityToken: aipro, tokensPerNFT: parseEther('100000'),
    quoteNormalNativeFee: 15n, quoteSpecificNativeFee: 35n, decimals: 18,
    oldestTokenId: 8n, inInventory: true, ...overrides,
  }
  const config = concatHex([pool, aipro, factory, community, silver, '0x0000'])
  client.chain = { id: 56 }
  client.multicall.mock.mockImplementation(async ({ contracts }) =>
    contracts[0].functionName === 'getRecord'
      ? [record(config), record(locker), record('0x')]
      : contracts.map(call => fields[call.functionName]))
  return client
}

function directOrder({ listed = false, key = poolKeys[+listed], command = '0x10', actions = '0x060c0f',
  value = 50n, token = aipro, min = 995n, deadline = 1200n, hook = '0x', direction = true } = {}) {
  const payload = encode('bytes,bytes[]', [actions, [
    encode('(' + keyTypes[+listed] + ',bool,uint128,uint128,bytes)', [[key, direction, 50n, min, hook]]),
    encode('address,uint256', [zeroAddress, 50n]),
    encode('address,uint256', [token, min]),
  ]])
  const data = encodeFunctionData({ abi: shopAbi, functionName: 'execute', args: [command, [payload], deadline] })
  return { from: player, to: listed ? pcs : uni, world, data, value, chainId: 56 }
}

test('checks the single native pool and exact swap on the pinned BSC snapshot', async t => {
  for (const listed of [false, true]) {
    const client = shopClient(t, { listed })
    const result = await validateDraft(client, directOrder({ listed }))
    assert.match(result, listed ? /PancakeSwap/ : /Uniswap v4 0.25%/)
    const calls = callsOnOneSnapshot(client)
    assert.deepEqual(calls.slice(0, 2), [roundReads, [
      [pump, 'createdTokens', [aipro]],
      [aipro, 'listed', undefined], [aipro, 'listingPending', undefined], [aipro, 'v4PoolId', undefined],
    ]])
    assert.equal(calls[2].length, 1)
    const [quoter, method, [[poolKey, direction, amount, hook]]] = calls[2][0]
    assert.equal(quoter, listed ? '0xd0737C9762912dD34c3271197E362Aa736Df0926' : '0x95C086d7fE28AdD842ee220fef225a777474d781')
    assert.equal(method, 'quoteExactInputSingle')
    assert.deepEqual(Object.values(poolKey), poolKeys[+listed])
    assert.deepEqual([direction, amount, hook], [true, 50n, '0x'])
  }
})

test('rejects different recipients, extra commands, sales, wrong amounts, stale or unprotected bids', async t => {
  for (const edit of [
    { token: player }, { direction: false }, { value: 51n }, { deadline: 999n }, { min: 0n },
    { min: 1n }, { min: 1001n }, { command: '0x1004' }, { actions: '0x060c0f04' },
    { hook: '0x01' }, { key: [zeroAddress, aipro, 3000, 25, zeroAddress] },
  ]) await assert.rejects(validateDraft(shopClient(t), directOrder(edit)))
  await assert.rejects(validateDraft(shopClient(t, { listed: true }), directOrder()))
  await assert.rejects(validateDraft(shopClient(t, { listed: true, v4PoolId: zeroHash }), directOrder({ listed: true })))
  await assert.rejects(validateDraft(shopClient(t, { listingPending: true }), directOrder()))
  await assert.rejects(validateDraft(shopClient(t), { ...directOrder(), to: player }))
})

test('AMM approvals and both purchase modes are limited to the round asset and exact quoted fees', async t => {
  const next = { from: player, world, to: vault, value: 15n, data: encodeFunctionData({ abi: shopAbi, functionName: 'buyNextNFT' }) }
  const choose = { ...next, value: 35n, data: encodeFunctionData({ abi: shopAbi, functionName: 'buySpecificNFT', args: [10n] }) }
  const approval = draft(aipro, 'approve', [vault, parseEther('100000')])
  assert.match(await validateDraft(shopClient(t), approval), /授权本局 NFT/)
  await assert.rejects(validateDraft(shopClient(t), draft(aipro, 'approve', [vault, 999n])))
  for (const order of [next, choose]) {
    const client = shopClient(t)
    assert.match(await validateDraft(client, order), order === next ? /队首.*#8/ : /指定购买.*#10/)
    assert.deepEqual(callsOnOneSnapshot(client), [roundReads, [[locker, 'nft', undefined]], [[nft, 'ammVault', undefined]], [
      [vault, order === next ? 'quoteNormalNativeFee' : 'quoteSpecificNativeFee', undefined],
      [vault, 'active', undefined], [vault, 'collection', undefined], [vault, 'communityToken', undefined],
      [vault, 'tokensPerNFT', undefined], [aipro, 'decimals', undefined],
      order === next ? [vault, 'oldestTokenId', undefined] : [vault, 'inInventory', [10n]],
    ]])
    await assert.rejects(validateDraft(shopClient(t), { ...order, value: order.value + 1n }))
    await assert.rejects(validateDraft(shopClient(t, { collection: player }), order))
    await assert.rejects(validateDraft(shopClient(t, { communityToken: player }), order))
    await assert.rejects(validateDraft(shopClient(t, { active: false }), order))
  }
  await assert.rejects(validateDraft(shopClient(t, { inInventory: false }), choose))
  await assert.rejects(validateDraft(shopClient(t, { oldestTokenId: 0n }), next))
})
