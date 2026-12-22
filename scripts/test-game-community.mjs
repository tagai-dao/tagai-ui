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
  relationships:true,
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
let page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:820}})
page.setDefaultTimeout(10000)
const requests=[]
let status='active'
let enabled=true
const state={gameId:game.gameId,liked:false,saved:false,likeCount:0,commentCount:0}
const rows=[]
const ops=[]
const graphOps=[]
let follows=false,friend=false,read=false
const economyOps=[]
let economyOwner=false, economyRegistered=false, economyActive=true, economyUpgraded=false
const economicState=()=>({gameId:game.gameId,tick:economyUpgraded?'FIREGAME':'AIPRO',originTick:'AIPRO',
  independentTick:economyUpgraded?'FIREGAME':null,owner:economyOwner,consent:economyActive,eligible:true,active:economyActive,
  targetTick:economyOwner?'FIREGAME':'AIPRO',token:'0x'+'4'.repeat(40),pool:'0x'+'6'.repeat(40),
  upgradeAvailable:economyOwner&&!economyUpgraded,steemRegistered:economyRegistered})
const owner={accountId:'384401',name:'AIPRO',handle:'aipro',avatar:'',followers:0,followings:0}
const player={accountId:'2',name:'Test Player',handle:'player',avatar:'',followers:0,followings:0}
let simulateLostResponse=true
let xBound=false
const account={twitterId:'1234',twitterName:'Test Player',twitterUsername:'player',accountType:0,accessToken:'test-session',steemId:null}
page.on('pageerror', error=>console.error(error.message))
const mock=async route=>{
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
  if(p.startsWith(api.replace('/games','/economy/'))) {
    const input=request.postDataJSON();economyOps.push(input);json={ok:true}
    if(input.kind==='upgrade'){economyUpgraded=true;economyActive=false;game.independentTick='FIREGAME';game.originTick='AIPRO';game.tick='FIREGAME'}
    if(input.kind==='consent')economyActive=input.on
    if(input.kind==='curate')json.curated=true
    else json.state=economicState()
  }
  if(p.startsWith(api.replace('/games','/relationships/'))) {
    const input=request.postDataJSON()
    graphOps.push({...input,header:request.headers().accesstoken})
    json={ok:true}
    const self=!input.subjectId||input.subjectId==='2'
    if(input.kind==='profile')json.profile={...(self?player:owner),self,followers:self?0:Number(follows),followings:self?Number(follows):0,following:!self&&follows,friends:friend}
    if(input.kind==='following')json.rows=follows?[owner]:[]
    if(input.kind==='followers')json.rows=[]
    if(input.kind==='friends')json.rows=friend?[owner]:[]
    if(input.kind==='follow'){follows=input.on;json.on=follows}
    if(input.kind==='invite')json.code='a'.repeat(32)
    if(input.kind==='accept')friend=true
    if(input.kind==='remove')friend=false
    if(input.kind==='notifications')Object.assign(json,{asOf:1780000001,rows:[{...owner,kind:'friend',subject:'',created:1780000000,unread:!read}]})
    if(input.kind==='readNotifications')read=true
  }
  if(p===api.replace('/games','/user') || p===api.replace('/games','/public')) {
    const input=request.postDataJSON()
    ops.push({...input,header:request.headers().accesstoken})
    json={ok:true}
    const forPost=postId=>({...state,postId,enrolled:1,amount:2,postTick:'AIPRO',saveCount:0})
    if(input.kind==='state') json.states=input.postIds?.map(forPost)||[state]
    if(input.kind==='xBinding') json.xBound=xBound
    if(input.kind==='like') {
      state.liked=input.on
      state.likeCount=Number(input.on)
      json.state=input.postId?forPost(input.postId):state
    }
    if(input.kind==='save') {
      state.saved=input.on
      json.state=input.postId?forPost(input.postId):state
    }
    if(input.kind==='comments') Object.assign(json,{rows,next:null})
    if(input.kind==='replies') {
      const reply=rows[0].replies[0]
      if(!input.before)Object.assign(json,{rows:rows[0].replies,next:'101'})
      else Object.assign(json,{rows:[{...reply,seq:'tgreply-'+'e'.repeat(32),body:'Older reply'},reply],next:null})
    }
    if(input.kind==='comment' || input.kind==='reply') {
      if(input.requireXBinding) {
        json.xBound=xBound
        if(!xBound) return route.fulfill({json,headers})
      }
      const row={seq:'tgpost-'+(rows.length?(rows.length+100).toString(16).padStart(32,'0'):'c'.repeat(32)),alias:'player',created:1780000000,canDelete:true,body:input.body,replies:[],
        contentType:input.contentType||'comment',videoUrl:input.videoUrl,postTick:game.tick,mine:true}
      if(input.parentId) {
        rows[0].replies.push({...row,seq:'tgreply-'+'d'.repeat(32)})
        rows[0].repliesNext='101'
      }
      else if(!rows.some(r=>r.requestId===input.requestId)){row.requestId=input.requestId;rows.unshift(row)}
      if(input.kind==='comment' && simulateLostResponse) {
        simulateLostResponse=false
        return route.fulfill({headers,status:503,json:{ok:false}})
      }
      json.seq=row.seq
      state.commentCount=rows.length
    }
    if(input.kind==='saved') Object.assign(json,{games:state.saved?[{...game,postId:post.tweetId}]:[],next:null})
  }
  if(p===api) json={games:enabled&&(!url.searchParams.has('authorId')||url.searchParams.get('authorId')===game.authorId)?[{...game,postId:post.tweetId}]:[],next:null}
  if(p===api+'/'+game.gameId) json={game:{...game,status}}
  if(p==='/community/detail') json={tick:'AIPRO',name:'AIPRO',tags:'[]'}
  if(p==='/tiptag/getETHPrice') json=451
  if(p==='/curation/getTweetById') json=post
  if(p==='/communityMiniTag/getCommunityMiniTags') json=[{id:1,type:3,tick:'AIPRO',name:game.title,gameId:game.gameId}]
  return route.fulfill({json,headers})
}
await page.route('**/*',mock)
let card=page.locator('.game-card').first()
try {
  if(!process.env.TAGAI_GRAPH_ONLY&&!process.env.TAGAI_ECONOMY_ONLY){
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
  await card.getByText(/Game community/).click()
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
  await card.getByText(game.title).waitFor()
  assert.equal(await page.getByRole('button',{name:'Games',exact:true}).evaluate(el=>el.parentElement.firstElementChild===el),true)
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
  assert.equal(await card.locator('button').count(),0)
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
  const actions=comments.locator('.game-post-actions')
  await comments.getByText('2 AIPRO').waitFor()
  const like=actions.getByRole('button',{name:/Like/})
  await like.click()
  await actions.locator('button[aria-pressed=true]').waitFor()
  await like.click()
  await actions.locator('button[aria-pressed=true]').waitFor({state:'hidden'})
  await actions.getByRole('button',{name:/Save/}).click()
  await actions.locator('button[aria-pressed=true]').waitFor()
  assert.ok(ops.filter(o=>o.kind==='like'||o.kind==='save').every(o=>o.postId===rows[0].seq))
  await actions.locator('button').first().click()
  const dialog=page.getByRole('dialog')
  await dialog.locator('[contenteditable]').first().fill('Test reply on X')
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button',{name:/10 OP/}).click()
  await dialog.getByText(/not linked to X/).waitFor()
  assert.equal(rows[0].replies.length,0)
  assert.deepEqual(await page.evaluate(()=>window.intents),[])
  xBound=true
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button',{name:/10 OP/}).click()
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
  post.tweetId=rows[0].seq
  game.momentKind='video'
  game.economyFeature=true
  await page.goto(origin+'/bsc/post-detail/'+post.tweetId)
  await page.locator('video[src*="_moment/"]').waitFor()
  await page.locator('.game-post-actions button[aria-pressed=true]').waitFor()
  await page.getByText('2 AIPRO').waitFor()
  await page.getByText('Test reply on X').waitFor()
  assert.equal(await card.locator('button').count(),0)
  assert.equal(await page.locator('.game-post-actions').count(),1)
  assert.equal(await page.locator('.game-post-actions').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
  await page.goto(origin+'/bsc/profile')
  await page.getByRole('tab',{name:'Saved games'}).click()
  await card.getByText(game.title).waitFor()
  await page.locator('button[aria-pressed=true]').filter({hasText:/Save/}).click()
  await page.getByText('No saved games yet').waitFor()
  }
  // A fresh browser page also exercises the direct, shareable public profile URL.
  await page.close()
  page=await browser.newPage({serviceWorkers:'block',viewport:{width:900,height:820}})
  page.setDefaultTimeout(15000)
  await page.route('**/*',mock)
  await page.addInitScript(user=>{localStorage.setItem('accountInfo',JSON.stringify(user))},account)
  card=page.locator('.game-card').first()
  page.on('pageerror',error=>console.error('graph page error',error.message))
  page.on('requestfailed',request=>{if(request.isNavigationRequest())console.error('navigation failed',request.url(),request.failure())})
  if(!process.env.TAGAI_ECONOMY_ONLY){
  await page.goto(origin+'/bsc/social-user/384401?lang=en',{waitUntil:'domcontentloaded',timeout:30000})
  await page.getByText('AIPRO',{exact:true}).first().waitFor()
  await page.getByRole('button',{name:'Follow',exact:true}).click()
  await page.getByRole('button',{name:'Unfollow',exact:true}).waitFor()
  await card.getByText(game.title).waitFor()
  await page.goto(origin+'/bsc/profile',{waitUntil:'domcontentloaded',timeout:30000})
  await page.getByRole('tab',{name:'TagAI social graph'}).click()
  await page.getByRole('link',{name:'AIPRO',exact:true}).waitFor()
  await page.getByRole('button',{name:'Friends',exact:true}).click()
  await page.getByRole('button',{name:'Generate invite'}).click()
  await page.getByRole('textbox',{name:'Generate invite'}).waitFor()
  await page.getByPlaceholder('Friend invite code').fill('b'.repeat(32))
  await page.getByRole('button',{name:'Accept invite'}).click()
  await page.getByRole('button',{name:'Remove friend'}).waitFor()
  await page.getByRole('button',{name:'Remove friend'}).click()
  await page.getByRole('button',{name:'Remove friend'}).waitFor({state:'hidden'})
  await page.goto(origin+'/bsc/notification',{waitUntil:'domcontentloaded',timeout:30000})
  await page.getByText('accepted your friend invite').waitFor()
  await page.getByRole('button',{name:'Mark as read'}).click()
  await page.waitForFunction(()=>!document.body.innerText.includes('●'))
  assert.ok(graphOps.some(o=>o.kind==='readNotifications'))
  assert.ok(graphOps.filter(o=>o.kind==='follow'||o.kind==='accept').every(o=>o.twitterId===account.twitterId&&o.header===account.accessToken))
  console.log('AIPRO unified social profile, authorship, follows, invite, removal and notification marker passed')
  }
  if(process.env.TAGAI_ECONOMY_ONLY){
    game.economyFeature=true;game.interactions=true;simulateLostResponse=false
    await page.goto(origin+detail+'?lang=en',{waitUntil:'domcontentloaded',timeout:30000})
    const manage=origin+'/bsc/studio/game-economy/'+game.gameId+'?lang=en'
    const economyPanel=page.getByLabel('Game economy')
    await page.locator('#discussion').waitFor()
    assert.equal(await economyPanel.count(),0)
    await page.goto(manage)
    await economyPanel.getByText(/Social curation enabled/).waitFor()
    await economyPanel.getByRole('button',{name:'VP curate'}).click()
    await page.getByRole('dialog').getByText(/Register or link Steem/).waitFor()
    assert.ok(!economyOps.some(o=>o.kind==='curate'))
    economyRegistered=true
    await page.reload({waitUntil:'domcontentloaded',timeout:30000})
    await economyPanel.getByRole('button',{name:'VP curate'}).click()
    await page.getByRole('dialog').getByRole('spinbutton').fill('4')
    await page.getByRole('dialog').getByRole('button',{name:'Confirm curation'}).click()
    await economyPanel.getByRole('button',{name:'Curated'}).waitFor()
    assert.ok(economyOps.some(o=>o.kind==='curate'&&o.vp===4&&o.postId===game.rootPostId))
    await page.goto(origin+detail)
    const discussion=page.locator('#discussion')
    await discussion.getByLabel('Game content type').selectOption('guide')
    await discussion.locator('textarea').fill('Guide to FireRed')
    await discussion.getByRole('button',{name:/200 OP/}).click()
    await discussion.getByText('Guide to FireRed').waitFor()
    assert.ok(ops.some(o=>o.kind==='comment'&&o.contentType==='guide'))
    assert.equal(await discussion.getByRole('checkbox').isChecked(),false)
    economyOwner=true
    await page.goto(manage,{waitUntil:'domcontentloaded',timeout:30000})
    await economyPanel.getByRole('button',{name:'Issue game TagCoin'}).waitFor()
    page.on('dialog',dialog=>dialog.accept())
    await economyPanel.getByRole('button',{name:/Upgrade to independent community/}).click()
    await economyPanel.getByText(/Independent game community #FIREGAME/).waitFor()
    await economyPanel.getByText(/Social curation disabled/).waitFor()
    await economyPanel.getByRole('button',{name:'Enable game curation'}).click()
    await economyPanel.getByText(/Social curation enabled/).waitFor()
    assert.equal(await card.getByText(/Launch post/).getAttribute('href'),'/bsc/post-detail/'+game.rootPostId)
    assert.ok(economyOps.some(o=>o.kind==='upgrade'&&o.tick==='FIREGAME'))
    console.log('AIPRO economy UI: explicit VP, unregistered Steem hint, classified guide, upgrade and separate author consent passed')
  }
  console.log('AIPRO signed-in without Steem: like/unlike, save, comment, native reply with opt-in X intent, saved list + unsave passed')
  console.log('AIPRO mobile + desktop: Games → community → feed card; Games first, withdrawal and tick mismatch passed')
} catch (error) {
  console.error(error.message,page.url(), requests.slice(-14), (await page.locator('body').innerText({timeout:1000}).catch(()=>'<page unavailable>')).slice(0,1000))
  throw error
} finally {
  await browser.close()
}
