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
