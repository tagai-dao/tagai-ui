import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import steem from 'steem'
import { postingPublic, signLink } from '../src/utils/steemLink.ts'

test('binding proof contains no WIF by default and cannot be reused for another scope', async () => {
  const wif = steem.auth.toWif('alice', randomBytes(32).toString('hex'), 'posting')
  const nonce = randomBytes(32).toString('hex')
  const proof = await signLink(wif, '123', 'alice', nonce, false, false)
  assert.equal(proof.pub, steem.auth.wifToPublic(wif))
  assert.ok(!JSON.stringify(proof).includes(wif))
  const sync = await signLink(wif, '123', 'alice', nonce, true, false)
  assert.ok(sync.wif === wif)
  assert.notEqual(sync.signature, proof.signature)
  assert.equal(postingPublic('not-a-key'), '')
  assert.equal(postingPublic(wif.slice(0,-1) + (wif.endsWith('1') ? '2' : '1')), '')
  await assert.rejects(signLink(wif, '123', 'alice', 'bad', false, false))
})
