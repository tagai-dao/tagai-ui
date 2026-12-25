import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { concatHex, encodeFunctionData, parseAbi, toHex, zeroAddress } from 'viem'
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
    { address: world },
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

function burnerClient(t, { consent, profile } = {}) {
  return {
    getBlock: async () => ({ number: blockNumber, timestamp: 1000n }),
    getCode: t.mock.fn(async () => code),
    multicall: t.mock.fn(async request => request.contracts.map(call => {
      const table = call.args[0]
      if (table === recordKey('BurnerConsent')) return record(consent ?? '0x')
      if (table === recordKey('Player')) return record(profile ?? '0x')
      return record('0x')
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
    '补充代理钱包测试 Gas',
  )
  const bound = burnerClient(t, { profile: playerRecord(proxy) })
  assert.equal(
    await validateDraft(bound, { from: player, to: proxy, world, value: 1n, data: '0x' }),
    '补充代理钱包测试 Gas',
  )
  const stranger = burnerClient(t)
  await assert.rejects(
    validateDraft(stranger, { from: player, to: proxy, world, value: 1n, data: '0x' }),
    /不是本局已授权的代理钱包/,
  )
})
