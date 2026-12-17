import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequestPost } from '../functions/api/studio-checkout-identity.ts'

const origin = 'https://tagai.fun'
const proof = {code:'a'.repeat(64),verifier:'b'.repeat(64)}
const request = (body,source=origin) => new Request(origin+'/api/studio-checkout-identity',{
  method:'POST',headers:{Origin:source},body:JSON.stringify(body)
})
test('only the verified account ID leaves the exchange after revocation', async t => {
  const token = 'c'.repeat(64)
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,init) => {
    calls.push(url)
    assert.equal(init.redirect, "manual")
    if (url.endsWith('/exchange')) {
      assert.deepEqual(JSON.parse(init.body),proof)
      return Response.json({data:{token,account:{id:'17'}}})
    }
    assert.equal(init.method,'DELETE')
    assert.equal(init.headers.Authorization,'Bearer '+token)
    return new Response(null,{status:204})
  })
  assert.equal((await onRequestPost({request:request(proof,'https://other.example')})).status,403)
  assert.equal((await onRequestPost({request:request({})})).status,400)
  assert.equal(calls.length,0)
  const result = await onRequestPost({request:request(proof)})
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{id:'17'})
  assert.equal(calls.length,2)
})

test('identity verification rejects redirects and reports an expired code', async t => {
 for (const status of [302,401]) {
  t.mock.method(globalThis,'fetch',async () => new Response(null,{status,headers:{Location:'https://other.example'}}))
  const result=await onRequestPost({request:request(proof)})
  assert.equal(result.status,status===401 ? 401 : 503)
  assert.equal(typeof (await result.json()).error,'string')
  t.mock.restoreAll()
 }
})

test('game review binds the exchanged account and wallet to the exact allowed action', async t => {
  const wallet = '0x' + 'd'.repeat(40)
  const ticket = 'e'.repeat(64)
  const draft = {accountId:'17', from:wallet, kind:'item', chainId:56, expires:Date.now()+300000,
    gameId:'1'.repeat(64), version:'2'.repeat(64)}
  const verified = {permission:'itemPayment', ticket:'f'.repeat(64), draft}
  let response = verified
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url)
    if (url.endsWith('/exchange')) {
      assert.deepEqual(JSON.parse(init.body),proof)
      return Response.json({token:'c'.repeat(64),account:{id:'17',walletAddress:wallet}})
    }
    if (url.endsWith('/session')) return new Response(null,{status:204})
    assert.equal(url,'https://play.tagclaw.com/_play/wallet-review')
    assert.deepEqual(JSON.parse(init.body),{ticket,accountId:'17',wallet,signing:true})
    assert.equal(init.headers.Authorization,undefined)
    return response ? Response.json(response) : new Response(null,{status:403})
  })
  const run = () => onRequestPost({request:request({...proof,ticket,signing:true,accountId:'123',wallet:'fake'})})
  const ok = await run()
  assert.deepEqual(await ok.json(),{id:'17',draft,ticket:verified.ticket})
  assert.ok(calls[1].endsWith('/session'))
  for (const kind of ['nativePayment','nftPurchase','nftSell','nftTransfer','nftMint','erc20Approve',
      'erc20Trade','erc20Transfer','tagai','nutbox']) {
    response = {...verified,permission:kind,draft:{...draft,kind,direct:true}}
    assert.equal((await run()).status,200)
    response.permission='itemPayment'
    assert.equal((await run()).status,403)
  }
  for (const invalid of [null, {...verified,permission:'nftDraw'}, {...verified,ticket},
    ...[{accountId:'8'},{from:'0x'+'a'.repeat(40)},{chainId:1},{expires:0},{version:''},{gameId:''},{kind:'unknown'}]
      .map(patch=>({...verified,draft:{...draft,...patch}}))]) {
    response = invalid
    assert.equal((await run()).status,403)
  }
})
