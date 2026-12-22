import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import {parse,compileScript} from '@vue/compiler-sfc'
import {createPinia, defineStore, setActivePinia} from 'pinia'

const source = readFileSync(new URL('../src/apis/communityGames.ts', import.meta.url),'utf8')
function fixture(read) {
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const api = {}
  new Function('exports', 'require', compiled.outputText)(api, name => name.endsWith('axios') ? {getDisplay:read} : {API_BASE_URL:'https://local.invalid'})
  return api
}
const pilot = {
  gameId:'e3c8be6bdd605c9ca25fd0a9a98f659058fa7d126c82a3efb3a5a9d1df6fd303',
  title:'Pokémon FireRed AIPRO', tick:'AIPRO', url:'https://play.tagclaw.com/aipro/e3c8be6bdd',
  status:'active', rootPostId:'tgroot-' + 'a'.repeat(32)
}
test('pilot game must match the requested game, never an untrusted or malformed URL', async () => {
  let game = pilot
  const api = fixture(async () => ({data:{game}}))
  assert.equal((await api.getGame(pilot.gameId)).gameId, pilot.gameId)
  assert.equal(api.gamePath({...pilot,tick:'中文'}),'/bsc/tag-detail/%E4%B8%AD%E6%96%87/games/'+pilot.gameId)
  for(const url of [pilot.url+'?url=foo',pilot.url.replace('.com','.com.example'),'javascript:alert(1)']) {
    game = {...pilot, url}
    await assert.rejects(api.getGame(pilot.gameId))
  }
  game = {...pilot,gameId:'1'.repeat(64)}
  await assert.rejects(api.getGame(pilot.gameId))
})
test('coalesces duplicate Feed reads, enforces BSC, respects the batch limit and drops mismatches', async () => {
  const counts = []
  const api = fixture(async (_path, params, chain) => {
    assert.equal(chain,56)
    counts.push(params.postIds.split(',').length)
    return {data:{games:[pilot,{...pilot,postId:'tgroot-'+'b'.repeat(32)}]}}
  })
  const posts = [pilot.rootPostId, pilot.rootPostId, 'tgroot-'+'b'.repeat(32), ...Array.from({length:49},(_,i)=>'tgpost-'+String(i).padStart(32,'0'))]
  const rows = await Promise.all(posts.map(api.findPostGame))
  assert.deepEqual(counts,[50,1])
  assert.equal(rows[0],pilot)
  assert.equal(rows[1],pilot)
  assert.ok(rows.slice(2).every(row=>!row))
})

test('SubTag requests pages 0,1, retries failed page, ignores stale tag and deduplicates overlap', async t => {
  const file = readFileSync(new URL('../src/views/tag-detail/communityMiniTags/CommonTags.vue', import.meta.url),'utf8')
  const script = compileScript(parse(file).descriptor,{id:'subtag-test'})
  const compiled = ts.transpileModule(script.content,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}})
  const calls = []
  const modules = {
    vue, 'vue-router':{useRouter:()=>({})},
    '@/stores/web3':{useAccountStore:()=>({})},
    '@/stores/curation':{useCurationStore:()=>({})},
    '@/utils/pump':{getTokenInfoOfTweets:async data=>data},
    '@/apis/api':{getCommunityTweetsWithTag:(tick,tag,page)=>new Promise((resolve,reject)=>calls.push({tick,tag,page,resolve,reject}))}
  }
  const out = {}
  new Function('require','exports',compiled.outputText)(name=>modules[name]??{},out)
  const scope = vue.effectScope()
  t.after(()=>scope.stop())
  const props = vue.reactive({appData:{tick:'AIPRO',tag:'a'}})
  const vm = scope.run(()=>out.default.setup(props,{expose(){}}))
  const flush = ()=>new Promise(resolve=>setImmediate(resolve))
  props.appData = {tick:'AIPRO',tag:'b'}
  await flush()
  calls[1].resolve(Array.from({length:30},(_,i)=>({tweetId:String(i)})))
  await flush()
  calls[0].resolve([])
  await flush()
  const request = vm.load()
  calls.at(-1).reject(Error('offline'))
  await request
  assert.equal(vm.failed.value,true)
  const retry = vm.load()
  calls.at(-1).resolve([{tweetId:'29'},{tweetId:'30'}])
  await retry
  assert.equal(vm.rows.value.length,31)
  assert.equal(vm.finished.value,true)
  assert.deepEqual(calls.map(c=>c.tag+c.page),['a0','b0','b1','b1'])
})

test('a pending write cannot leak to a new account or chain; guests stay read-only', async () => {
  setActivePinia(createPinia())
  const account = vue.reactive({sessionVersion:1,getAccountInfo:{twitterId:'1'}})
  const chain = vue.reactive({activeChainId:56})
  const writes = []
  const modules = {
    vue, pinia:{defineStore},
    './web3':{useAccountStore:()=>account}, './chain':{useChainStore:()=>chain},
    './common':{useModalStore:()=>({setModalVisible(){}})},
    '@/types':{GlobalModalType:{Login:1}},
    '@/apis/communityGames':{gameApi:'test'},
    '@/apis/axios':{post:(path,body)=>new Promise(resolve=>writes.push({path,body,resolve}))},
  }
  const out = {}
  const file = readFileSync(new URL('../src/stores/gameSocial.ts', import.meta.url),'utf8')
  const compiled = ts.transpileModule(file,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}})
  new Function('require','exports',compiled.outputText)(name=>modules[name],out)
  const store = out.useGameSocial()
  const gameId=pilot.gameId
  store.states.set(gameId,{gameId,liked:false})
  const saving=store.toggle(gameId,'like')
  await store.toggle(gameId,'like')
  assert.equal(writes.length,1)
  assert.deepEqual(writes[0].body,{gameId,kind:'like',on:true,twitterId:'1'})
  account.getAccountInfo.twitterId='2'
  writes[0].resolve({ok:true,state:{gameId,liked:true}})
  await saving
  assert.equal(store.states.size,0)
  chain.activeChainId=4663
  await assert.rejects(store.request('comments',{gameId}))
  chain.activeChainId=56
  account.getAccountInfo=null
  await assert.rejects(store.request('save',{gameId,on:true}))
  assert.equal(writes.length,1)
  const pendingReplies=store.request('replies',{gameId,parentId:'tgpost-'+'a'.repeat(32),before:'101'})
  assert.equal(writes[1].path,'test/public')
  account.getAccountInfo={twitterId:'3'}
  writes[1].resolve({ok:true,rows:[{body:'stale'}],next:null})
  await assert.rejects(pendingReplies)
  const momentId='c'.repeat(32),postId='tgpost-'+momentId
  store.refresh(postId)
  await new Promise(setImmediate)
  writes[2].resolve({ok:false})
  await new Promise(setImmediate)
  assert.deepEqual(writes[3].body.momentIds,[momentId])
  const state={gameId,postId,momentId,liked:false}
  writes[3].resolve({ok:true,states:[state]})
  await new Promise(setImmediate)
  const toggle=store.toggle(postId,'like')
  assert.deepEqual(writes[4].body,{kind:'like',gameId,momentId,on:true,twitterId:'3'})
  writes[4].resolve({ok:true,state:{...state,liked:true}})
  await toggle
  assert.equal(store.states.get(postId).liked,true)
})
