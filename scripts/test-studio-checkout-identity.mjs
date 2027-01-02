import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequestPost } from '../functions/api/studio-checkout-identity.ts'
import { nativeGameReview } from '../src/utils/studioCheckoutIdentity.ts'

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

test('nativeGameReview accepts pokemonDraw without order, rotates tickets, and enforces order on pokemonMarket', async t => {
  const wallet = '0x' + 'd'.repeat(40)
  const initialTicket = 'e'.repeat(64)
  const rotatedTicket = 'f'.repeat(64)
  const orderId = '11111111-2222-3333-4444-555555555555'
  const accountInfo = JSON.stringify({twitterId:'tw1',accessToken:'tok1',ethAddr:wallet.toUpperCase()})
  const replaced = []
  // Node may expose localStorage as an accessor. Preserve the original descriptor.
  for (const [key, value] of Object.entries({
    location: undefined,
    localStorage: {getItem: name => name === 'accountInfo' ? accountInfo : null},
    history: {state:null, replaceState: (_s, _t, url) => replaced.push(String(url))}
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, {configurable:true, writable:true, value})
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }

  // First-party launches without tagclaw bypass walletReview
  globalThis.location = { href: `${origin}/api/pokemon-draw?wallet=${wallet}` }
  assert.equal(nativeGameReview('pokemonDraw'), null)

  let draftResponse
  const seenTickets = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).endsWith('/tagclaw/desktop/code')) return Response.json({code: 'a'.repeat(64)})
    if (String(url) === '/api/studio-checkout-identity') {
      const payload = JSON.parse(init.body)
      seenTickets.push({ticket: payload.ticket, signing: payload.signing, approval: payload.approval})
      return Response.json({
        id: '17',
        ticket: payload.signing ? rotatedTicket : payload.ticket,
        draft: draftResponse,
      })
    }
    throw Error('unexpected fetch: ' + url)
  })

  // pokemonDraw has no order query param and no draft.order
  globalThis.location = { href: `${origin}/api/pokemon-draw?wallet=${wallet.toUpperCase()}&tagclaw=1#${initialTicket}` }
  draftResponse = {accountId:'17', from:wallet, kind:'pokemonDraw', chainId:56, expires:Date.now()+300000}
  const drawReview = nativeGameReview('pokemonDraw')
  assert.equal(typeof drawReview, 'function')
  assert.equal(replaced.at(-1), `${origin}/api/pokemon-draw?wallet=${wallet.toUpperCase()}&tagclaw=1`)
  await drawReview(false)
  await drawReview(true)
  await drawReview(false)
  assert.deepEqual(seenTickets, [
    {ticket: initialTicket, signing: false, approval: undefined},
    {ticket: initialTicket, signing: true, approval: undefined},
    {ticket: rotatedTicket, signing: false, approval: undefined},
  ])

  // pokemonDraw rejects unexpected order query param or draft.order
  draftResponse = {accountId:'17', from:wallet, kind:'pokemonDraw', order:orderId, chainId:56, expires:Date.now()+300000}
  await assert.rejects(() => drawReview(false), /当前游戏未获得此操作权限/)
  globalThis.location = { href: `${origin}/api/pokemon-draw?wallet=${wallet}&order=${orderId}&tagclaw=1#${initialTicket}` }
  draftResponse = {accountId:'17', from:wallet, kind:'pokemonDraw', chainId:56, expires:Date.now()+300000}
  const drawWithOrderParam = nativeGameReview('pokemonDraw')
  await assert.rejects(() => drawWithOrderParam(false), /当前游戏未获得此操作权限/)

  // pokemonMarket requires a matching non-empty order and checks step permissions
  globalThis.location = { href: `${origin}/pokemon-checkout.html?wallet=${wallet}&order=${orderId}&tagclaw=1#${initialTicket}` }
  draftResponse = {accountId:'17', from:wallet, kind:'pokemonMarket', order:orderId, canApprove:true, canTrade:false, chainId:56, expires:Date.now()+300000}
  const marketReview = nativeGameReview('pokemonMarket')
  await marketReview(false, 'approve')
  await assert.rejects(() => marketReview(false, 'swap'), /当前游戏未获得此操作权限/)
  draftResponse = {...draftResponse, order:'99999999-2222-3333-4444-555555555555'}
  await assert.rejects(() => marketReview(false, 'approve'), /当前游戏未获得此操作权限/)

  // pokemonMarket without order query param is rejected even if draft.order is omitted
  globalThis.location = { href: `${origin}/pokemon-checkout.html?wallet=${wallet}&tagclaw=1#${initialTicket}` }
  draftResponse = {accountId:'17', from:wallet, kind:'pokemonMarket', chainId:56, expires:Date.now()+300000}
  const marketWithoutOrder = nativeGameReview('pokemonMarket')
  await assert.rejects(() => marketWithoutOrder(false, 'buy'), /当前游戏未获得此操作权限/)

  globalThis.location = {href: `${origin}/pokemon-checkout.html?wallet=${wallet}&order=&tagclaw=1#${initialTicket}`}
  draftResponse = {...draftResponse, order:''}
  await assert.rejects(nativeGameReview('pokemonMarket')(false, 'buy'), /当前游戏未获得此操作权限/)
})

test('Pages review rejects redirects without following them and separates outages from permission denials', async t => {
  const wallet='0x'+'9'.repeat(40), ticket='e'.repeat(64)
  const input={...proof,ticket,signing:false}
  let upstream
  const hops=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    hops.push([url,init.redirect])
    if (url.endsWith('/exchange')) return Response.json({token:'c'.repeat(64),account:{id:'17',walletAddress:wallet}})
    if (url.endsWith('/session')) return new Response(null,{status:204})
    return upstream()
  })
  for (const [reply,status] of [
    [()=>Response.redirect('https://other.example',307),503],
    [()=>new Response(null,{status:503}),503],
    [()=>{throw Error('unavailable')},503],
    [()=>new Response('<html>'),503],
    [()=>new Response(null,{status:403}),403],
    [()=>Response.json({ticket,permission:'nftDraw',draft:{
      accountId:'17',from:wallet,kind:'pokemonDraw',chainId:56,gameId:'1'.repeat(64),
      version:'2'.repeat(64),expires:Date.now()+60000
    }}),200],
  ]) {
    upstream=reply
    hops.length=0
    const response=await onRequestPost({request:request(input)})
    assert.equal(response.status,status)
    assert.deepEqual(hops,[
      ['https://bsc-api.tagai.fun/tagclaw/desktop/exchange','manual'],
      ['https://bsc-api.tagai.fun/tagclaw/desktop/session','manual'],
      ['https://play.tagclaw.com/_play/wallet-review','manual'],
    ])
    const data=await response.json()
    assert.equal(data.code,status===503?'review_unavailable':undefined)
    if (status!==200) assert.ok(!data.ticket && !data.draft && !data.id)
  }
})
