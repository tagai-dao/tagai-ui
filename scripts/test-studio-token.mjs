import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { resolve } from 'node:path'
import { encodeFunctionData } from 'viem'

const bundle = await build({
  stdin: {
    contents: `
  export * from './src/utils/studioToken'
  export * from './src/utils/studioTokenSimulation'
  export { BSC_CHAIN } from './src/config/chains'
  export { default as assets } from './src/utils/v13/creation-assets.json'
`,
    resolveDir: process.cwd(),
  },
  tsconfig: resolve('tsconfig.app.json'),
  platform: 'node',
  format: 'esm',
  define: { 'import.meta.env': '{}' },
  bundle: true,
  write: false,
})
const { parseStudioToken, checkStudioWallet, simulate, confirmIssue, BSC_CHAIN, assets } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const from = '0x' + '11'.repeat(20)
const payload = {
  v: 1,
  chainId: 56,
  version: 19,
  accountId: '11',
  from,
  expires: Date.now() + 300000,
  fields: {
    tick: 'GAME',
    logoUrl: 'https://example.org/game.png',
    desc: '游戏',
    indexName: 'Game',
    indexSymbol: 'GAME',
    assets: assets[0].address,
    weights: '10000',
    basketFee: '100',
    creatorShare: '200',
    ownership: 'yes',
    initialBuy: '0.01',
    tradeReward: '0',
  },
}
const parse = (overrides = {}, fields = {}) =>
  parseStudioToken(
    Buffer.from(
      JSON.stringify({
        ...payload,
        ...overrides,
        fields: { ...payload.fields, ...fields },
      }),
    ).toString('base64url'),
  )
test('strict draft boundary and exact BNB conversion', () => {
  assert.equal(parse().initialWei, 10000000000000000n)
  assert.equal(parse().desc, '游戏')
  for (const invalid of [{ expires: 1 }, { chainId: 1 }, { version: 18 }, { secret: 'x' }, { accountId: '' }])
    assert.throws(() => parse(invalid))
  for (const fields of [
    { ownership: '' },
    { initialBuy: '1e2' },
    { initialBuy: '0.0000000000000000001' },
    { weights: '9999' },
    { logoUrl: 'javascript:alert(1)' },
    { other: 'x' },
  ])
    assert.throws(() => parse({}, fields))
})
test('wrong account, wallet or chain stops review and no signing RPC is requested', async () => {
  const check = (id, chain, address) =>
    checkStudioWallet(parse(), id, from, {
      request: async ({ method }) => {
        assert.ok(['eth_chainId', 'eth_accounts'].includes(method))
        return method === 'eth_chainId' ? chain : [address]
      },
    })
  await check('11', '0x38', from)
  await assert.rejects(check('12', 56, from))
  await assert.rejects(check('11', 1, from))
  await assert.rejects(check('11', 56, '0x' + '22'.repeat(20)))
})
for (const reward of ['0', '100'])
  test('fixed block V19 simulation, trade reward ' + reward, async () => {
    let calls = 0,
      simulated = false
    const d = BSC_CHAIN.contracts
    const client = {
      chain: { id: 56 },
      getChainId: async () => 56,
      getBlockNumber: async () => 123n,
      async multicall({ contracts, blockNumber, allowFailure }) {
        assert.equal(blockNumber, 123n)
        assert.equal(allowFailure, false)
        if (++calls === 1) {
          assert.ok(contracts.every((c) => c.address === d.pump19))
          return [from, from, 123n, d.tokenImplementation19, ...assets.map(() => true)]
        }
        if (calls === 2) return [false, 200n, 300n, 400n, ['Trade', 8000, true], true]
        assert.deepEqual(
          contracts.map((c) => c.address),
          [d.nutboxRouter19, d.basketRegistry19],
        )
        return [true, true]
      },
      async simulateContract(request) {
        simulated = true
        assert.equal(request.blockNumber, 123n)
        assert.equal(request.address, d.pump19)
        assert.equal(request.value, 10000000000000000n + (reward === '0' ? 1023n : 1423n))
        assert.equal(request.args.length, reward === '0' ? 3 : 4)
        assert.ok(encodeFunctionData(request).startsWith('0x'))
        return { result: from }
      },
    }
    const draft = parse({}, { tradeReward: reward })
    const reviewed = await simulate(draft, client, async () => '0x' + '00'.repeat(32))
    assert.equal(calls, 3)
    assert.ok(simulated)
    const order = []
    const deps = {
      client,
      authorize: async () => order.push('auth'),
      reserve: async () => order.push('reserve'),
      send: async (tx, opts) => {
        order.push('wallet')
        assert.equal(tx.chainId, 56)
        assert.equal(tx.data, reviewed.data)
        assert.equal(tx.value, reviewed.fee + draft.initialWei)
        assert.equal(tx.to, d.pump19)
        assert.equal(opts.address, draft.from)
        assert.equal(opts.uiOptions.showWalletUIs, true)
        return { hash: '0x' + '12'.repeat(32) }
      },
    }
    calls = 0
    await assert.rejects(confirmIssue(draft, { ...reviewed, fee: 1n }, deps), /费用/)
    assert.deepEqual(order, ['auth'])
    calls = 0
    await confirmIssue(draft, reviewed, deps)
    assert.deepEqual(order, ['auth', 'auth', 'reserve', 'auth', 'wallet'])
  })
