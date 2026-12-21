// npm run build-only -- --outDir node_modules/.tmp/game-hub-acceptance
// node scripts/test-game-community.mjs  (Playwright Chromium; no live credentials or writes)
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const out = resolve('node_modules/.tmp/game-hub-acceptance')
const origin = 'http://localhost:4173'
const game = {
  gameId:'e3c8be6bdd605c9ca25fd0a9a98f659058fa7d126c82a3efb3a5a9d1df6fd303',
  title:'Pokémon FireRed AIPRO', authorId:'384401', tick:'AIPRO',
  url:'https://play.tagclaw.com/aipro/e3c8be6bdd',
  description:'AIPRO isolation test', status:'active',
  rootPostId:'tgroot-' + 'a'.repeat(32), tag:'game_e3c8be6bdd',
}
const post = {
  tweetId:game.rootPostId, twitterId:'384401', twitterName:'AIPRO', twitterUsername:'aipro',
  content:'Test launch', tick:game.tick, tags:'["AIPRO"]', tweetTime:'2026-11-10 10:00:00', accountType:0
}
const api='/tagclaw/game-social/v1/games'
const hub='/bsc/tag-detail/AIPRO'
const detail=hub+'/games/'+game.gameId
const browser=await chromium.launch()
const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:820}})
page.setDefaultTimeout(10000)
const requests=[]
let status='active'
let enabled=true
const state={gameId:game.gameId,liked:false,saved:false,likeCount:0,commentCount:0}
const rows=[]
const ops=[]
let simulateLostResponse=true
let xBound=false
const account={twitterId:'1234',twitterName:'Test Player',twitterUsername:'player',accountType:0,accessToken:'test-session',steemId:null}
page.on('pageerror', error=>console.error(error.message))
await page.route('**/*', async route=>{
  const request=route.request()
  const url=new URL(request.url())
  const p=url.pathname
  if (url.origin===origin) {
    const file = resolve(out, request.isNavigationRequest()?'index.html':p.slice(1))
    if (!file.startsWith(out+'/')) return route.abort()
    return route.fulfill({path:file}).catch(()=>route.abort())
  }
  if (url.hostname!=='bsc-api.tagai.fun') return route.abort()
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'*'}
  if(request.method()==='OPTIONS') return route.fulfill({headers,status:204})
  requests.push(p+url.search)
  let json=[]
  if(p==='/user/getUserProfile') json=account
  if(p==='/user/getVPOP') json={op:5000,vp:0}
  if(p===api.replace('/games','/user') || p===api.replace('/games','/public')) {
    const input=request.postDataJSON()
    ops.push({...input,header:request.headers().accesstoken})
    json={ok:true}
    if(input.kind==='state') json.states=[state]
    if(input.kind==='xBinding') json.xBound=xBound
    if(input.kind==='like') {
      state.liked=input.on
      state.likeCount=Number(input.on)
      json.state=state
    }
    if(input.kind==='save') {
      state.saved=input.on
      json.state=state
    }
    if(input.kind==='comments') Object.assign(json,{rows,next:null})
    if(input.kind==='replies') {
      const reply=rows[0].replies[0]
      Object.assign(json,{rows:[{...reply,seq:'tgreply-'+'e'.repeat(32),body:'Older reply'},reply],next:null})
    }
    if(input.kind==='comment' || input.kind==='reply') {
      if(input.requireXBinding) {
        json.xBound=xBound
        if(!xBound) return route.fulfill({json,headers})
      }
      const row={seq:'tgpost-'+'c'.repeat(32),alias:'player',created:1780000000,canDelete:true,body:input.body,replies:[]}
      if(input.parentId) {
        rows[0].replies.push({...row,seq:'tgreply-'+'d'.repeat(32)})
        rows[0].repliesNext='101'
      }
      else if(!rows.length) rows.push(row)
      if(input.kind==='comment' && simulateLostResponse) {
        simulateLostResponse=false
        return route.fulfill({headers,status:503,json:{ok:false}})
      }
      json.seq=row.seq
      state.commentCount=rows.length
    }
    if(input.kind==='saved') Object.assign(json,{games:state.saved?[game]:[],next:null})
  }
  if(p===api) json={games:enabled?[{...game,postId:post.tweetId}]:[],next:null}
  if(p===api+'/'+game.gameId) json={game:{...game,status}}
  if(p==='/community/detail') json={tick:'AIPRO',name:'AIPRO',tags:'[]'}
  if(p==='/tiptag/getETHPrice') json=451
  if(p==='/curation/getTweetById') json=post
  if(p==='/communityMiniTag/getCommunityMiniTags') json=[{id:1,type:3,tick:'AIPRO',name:game.title,gameId:game.gameId}]
  return route.fulfill({json,headers})
})
const card=page.locator('.game-card').first()
try {
  await page.goto(origin+hub+'?tab=play&play=games&lang=en')
  await card.getByText(game.title).waitFor()
  assert.equal(await card.getByText(/Play now/).getAttribute('href'),game.url)
  await card.getByText(/Game community/).click()
  await page.waitForURL(origin+detail)
  await card.getByText(/Launch post/).click()
  await page.waitForURL(origin+'/bsc/post-detail/'+post.tweetId)
  await card.getByText(game.title).waitFor()
  assert.ok(requests.some(p=>p.startsWith(api+'?postIds='+game.rootPostId)))
  assert.equal(await page.locator('a[href*="x.com/aipro/status/tgroot"]').count(),0)
  await page.setViewportSize({width:1280,height:860})
  await page.goto(origin+hub+'?tab=activity')
  await page.getByRole('link',{name:new RegExp(game.title)}).first().click()
  await page.waitForURL(origin+detail)
  await card.getByText(game.title).waitFor()
  status='withdrawn'
  await page.reload()
  await card.getByText('Currently unavailable').waitFor()
  assert.equal(await card.locator('a[href^="https://play.tagclaw.com"]').count(),0)
  await page.goto(origin+detail.replace('AIPRO','Other'))
  await page.getByText('Game not found in this community.').waitFor()
  status='active'
  await page.goto(origin+hub+'?tab=play')
  await page.getByRole('button',{name:'Games',exact:true}).waitFor()
  assert.equal(await card.count(),0,'Games must not displace the existing default Play tab')
  enabled=false
  const empty = page.waitForResponse(r => r.url().includes(api+'?tick=AIPRO'))
  await page.reload()
  await empty
  await page.getByRole('button',{name:'AI',exact:true}).first().waitFor()
  assert.equal(await page.getByRole('button',{name:'Games',exact:true}).count(),0)
  assert.equal(await card.count(),0,'rollout off: no game entry or cards')
  enabled=true
  game.interactions=true
  await page.setViewportSize({width:390,height:820})
  await page.addInitScript(user=>{
    localStorage.setItem('accountInfo',JSON.stringify(user))
    window.intents=[]
    window.open=url=>{window.intents.push(url);return null}
  },account)
  await page.goto(origin+detail)
  const like=card.getByRole('button',{name:/Like/})
  await like.click()
  await card.getByRole('button',{name:/Like 1/}).waitFor()
  await like.click()
  await card.getByRole('button',{name:/Like 0/}).waitFor()
  await card.getByRole('button',{name:/Save/}).click()
  await card.locator('button[aria-pressed=true]').waitFor()
  const comments=page.locator('#discussion')
  const x=comments.getByRole('checkbox')
  assert.equal(await x.isChecked(),false)
  await comments.locator('textarea').fill('Test comment without Steem')
  await x.click()
  await comments.getByText(/not linked to X/).waitFor()
  assert.equal(await x.isChecked(),false)
  assert.equal(await comments.locator('textarea').inputValue(),'Test comment without Steem')
  assert.equal(ops.at(-1).kind,'xBinding')
  assert.equal(ops.at(-1).body,undefined)
  await comments.getByRole('button',{name:/200 OP/}).click()
  await comments.getByRole('alert').waitFor()
  assert.equal(await comments.locator('textarea').inputValue(),'Test comment without Steem')
  await comments.getByRole('button',{name:/200 OP/}).click()
  await comments.getByText('Test comment without Steem').waitFor()
  const attempts = ops.filter(op=>op.kind==='comment')
  assert.equal(attempts.length,2)
  assert.ok(attempts[0].requestId && attempts[0].requestId===attempts[1].requestId)
  assert.deepEqual(await page.evaluate(()=>window.intents),[])
  await comments.getByRole('button',{name:'Reply'}).click()
  await comments.locator('textarea').fill('Test reply on X')
  xBound=true
  await x.check()
  await comments.locator('button[type=submit]:enabled').waitFor()
  xBound=false
  await comments.getByRole('button',{name:/10 OP/}).click()
  await comments.getByText(/not linked to X/).waitFor()
  assert.equal(await x.isChecked(),false)
  assert.equal(await comments.locator('textarea').inputValue(),'Test reply on X')
  assert.deepEqual(await page.evaluate(()=>window.intents),[])
  assert.equal(rows[0].replies.length,0)
  xBound=true
  await x.check()
  await comments.getByRole('button',{name:/10 OP/}).click()
  await comments.getByText('Test reply on X').waitFor()
  await comments.getByText('Load earlier replies').click()
  await comments.getByText('Older reply').waitFor()
  assert.deepEqual(await comments.locator('article p').allTextContents(),['Test comment without Steem','Older reply','Test reply on X'])
  assert.ok(ops.find(o=>o.kind==='replies'&&o.parentId===rows[0].seq&&o.before==='101'))
  assert.equal(await comments.getByText('Load earlier replies').count(),0)
  assert.equal(await x.isChecked(),false)
  const intents=await page.evaluate(()=>window.intents)
  assert.equal(intents.length,1)
  assert.equal(new URL(intents[0]).searchParams.get('text'),'Test reply on X')
  assert.ok(ops.every(o=>o.twitterId===account.twitterId&&o.header===account.accessToken))
  assert.ok(!requests.some(p=>p.includes('/curation/curate')))
  assert.deepEqual(ops.filter(o=>o.kind==='like').map(o=>o.on),[true,false])
  assert.ok(ops.find(o=>o.kind==='reply'&&o.parentId===rows[0].seq))
  await page.goto(origin+'/bsc/profile')
  await page.getByRole('tab',{name:'Saved games'}).click()
  await card.getByText(game.title).waitFor()
  await card.getByRole('button',{name:/Save/}).click()
  await page.getByText('No saved games yet').waitFor()
  console.log('AIPRO signed-in without Steem: like/unlike, save, comment, reply + explicit X intent, saved list + unsave passed')
  console.log('AIPRO mobile + desktop: Games → community → feed card; SubTag, withdrawal and tick mismatch passed')
} catch (error) {
  console.error(page.url(), requests.slice(-14), (await page.locator('body').innerText()).slice(0,600))
  throw error
} finally {
  await browser.close()
}
