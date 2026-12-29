import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptsGameRequest, checkPublishedRound, dfOrigin, localDfOrigin } from '../src/react_app/df-origins.mjs'

test('only accepts the published site on BSC and the existing local game on Anvil', () => {
  assert.equal(acceptsGameRequest('https://df.tagai.fun', 56), true)
  assert.equal(acceptsGameRequest('http://127.0.0.1:18649', 31337), true)
  for (const [origin, chain] of [[dfOrigin, 31337], [localDfOrigin, 56],
    ['https://df.tagai.fun.example.com', 56], ['http://df.tagai.fun', 56],
    ['http://127.0.0.1:8000', 31337], [dfOrigin, '56'], [dfOrigin, 1]]) {
    assert.equal(acceptsGameRequest(origin, chain), false)
  }
})

test('only accepts published current or previous BSC worlds', async t => {
  const world = '0x' + '1'.repeat(40)
  const previous = '0x' + '2'.repeat(40)
  const round = { origin: dfOrigin, chainId: 56, world, previousRounds: [{ world: previous }] }
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'https://df.tagai.fun/round.json')
    return Response.json(round)
  })
  await checkPublishedRound({ chainId: 56, world })
  await checkPublishedRound({ chainId: 56, world: previous })
  await assert.rejects(checkPublishedRound({ chainId: 56, world: '0x' + '3'.repeat(40) }))
  await assert.rejects(checkPublishedRound({ chainId: 56, world: previous, funding: {} }))
  await checkPublishedRound({ chainId: 56, world, funding: {} })
  round.status = 'pending'
  await assert.rejects(checkPublishedRound({ chainId: 56, world }))
  delete round.status
  round.chainId = 31337
  await assert.rejects(checkPublishedRound({ chainId: 56, world }))
})
