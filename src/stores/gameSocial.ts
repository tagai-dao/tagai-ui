import type { GameEconomyState } from '@/components/tweets/GameEconomyPanel.vue'
import { defineStore } from 'pinia'
import { computed, reactive, watch } from 'vue'
import { useAccountStore } from './web3'
import { useChainStore } from './chain'
import { useModalStore } from './common'
import { GlobalModalType } from '@/types'
import { gameApi } from '@/apis/communityGames'
import { post } from '@/apis/axios'

export interface GameState {
  gameId: string
  momentId?: string
  postId?: string
  postTick?: string
  dayNumber?: number
  mine?: boolean
  curated?: boolean
  curatorCount?: number
  enrolled?: number
  amount?: number
  authorAmount?: number
  curateAmount?: number
  isSettled?: number
  liked: boolean
  saved: boolean
  likeCount: number
  saveCount: number
  commentCount: number
}

export const useGameSocial = defineStore('gameSocial', () => {
  const account = useAccountStore()
  const chain = useChainStore()
  const actor = computed(() => account.getAccountInfo?.twitterId || '')
  const scope = computed(() => [chain.activeChainId, actor.value, account.sessionVersion].join(':'))
  const states = reactive(new Map<string,GameState>())
  const busy = reactive(new Set<string>())
  const errors = reactive(new Set<string>())
  const pending = new Set<string>()
  const revisions = new Map<string,number>()
  const statuses = new Map<string, Promise<GameEconomyState>>()
  function status(gameId:string) {
    const existing=statuses.get(gameId)
    if(existing)return existing
    const task=economy<{state:GameEconomyState}>('status',{gameId}).then(r=>r.state)
    statuses.set(gameId,task)
    const clear=()=>{if(statuses.get(gameId)===task)statuses.delete(gameId)}
    task.then(()=>setTimeout(clear,15000),clear)
    return task
  }
  let generation = 0

  watch(scope, () => {
    generation++
    states.clear()
    statuses.clear()
    busy.clear()
    errors.clear()
    pending.clear()
    revisions.clear()
  }, {flush:'sync'})

  function requireUser() {
    if (actor.value) return true
    useModalStore().setModalVisible(true,GlobalModalType.Login)
    return false
  }

  async function request<T>(kind:string, params:object):Promise<T> {
    const current = generation
    const twitterId = actor.value
    if (chain.activeChainId !== 56 || (!twitterId && !['state','comments','replies'].includes(kind))) throw Error('Inactive session')
    const result = await post(gameApi + (twitterId ? '/user' : '/public'), {kind, ...params, twitterId:twitterId || undefined}, {
      refreshAuth:false, headers:{'X-Chain-Id':'56'}, 'axios-retry': {retries:0}
    }) as T & {ok:boolean}
    if (generation !== current || !result?.ok) throw Error('Game request failed')
    return result
  }

  async function relationship<T>(kind:string,params:object={}):Promise<T> {
    const current=generation, twitterId=actor.value
    if(chain.activeChainId!==56||(!twitterId&&!['profile','profiles'].includes(kind)))throw Error('Inactive session')
    const result=await post(gameApi+'/relationships/'+(twitterId?'user':'public'),
      {...params,kind,twitterId:twitterId||undefined},
      {refreshAuth:false,headers:{'X-Chain-Id':'56'},'axios-retry':{retries:0}}) as T & {ok:boolean}
    if(current!==generation||!result?.ok)throw Error('Relationship request failed')
    return result
  }
  async function economy<T>(kind:string,params:object):Promise<T> {
    const current=generation, twitterId=actor.value
    if(chain.activeChainId!==56||(!twitterId&&kind!=='status'))throw Error('Inactive session')
    const result=await post(gameApi+'/economy/'+(twitterId?'user':'public'),{...params,kind,twitterId:twitterId||undefined},
      {refreshAuth:false,headers:{'X-Chain-Id':'56'},'axios-retry':{retries:0}}) as T & {ok:boolean}
    if(current!==generation||!result?.ok)throw Error('Game economy request failed')
    return result
  }

  function refresh(id:string) {
    if (chain.activeChainId !== 56) return
    if (!pending.size) queueMicrotask(flush)
    pending.add(id)
    errors.delete(id)
  }
  async function flush() {
    const current = generation
    const ids = [...pending]
    pending.clear()
    while (ids.length && current === generation) {
      const length = ids[0].length
      const posts = ids[0].startsWith('tgpost-')
      const gameIds:string[]=[]
      while(ids.length && gameIds.length<50 && ids[0].length===length) gameIds.push(ids.shift()!)
      const expected = new Map(gameIds.map(id => [id, revisions.get(id)]))
      let data = await request<{states:GameState[]}>('state', posts?{postIds:gameIds}:length===32?{momentIds:gameIds}:{gameIds}).catch(()=>null)
      if (generation !== current) return
      // During a rolling API deployment older nodes only resolve moments.
      // Require their authoritative mapping. Never retry a write as a game like.
      if(posts && !data){
        const momentIds=gameIds.map(id=>id.slice(7))
        const legacy=await request<{states:GameState[]}>('state',{momentIds}).catch(()=>null)
        if(generation!==current)return
        if(legacy)data={states:legacy.states.filter(s=>s.momentId && s.postId==='tgpost-'+s.momentId)}
      }
      for (const id of gameIds) {
        if (expected.get(id)!==revisions.get(id) || busy.has(id)) continue
        const state = data?.states?.find(s => (posts?s.postId:s.momentId||s.gameId)===id)
        if (state) states.set(id,state)
        else errors.add(id)
      }
    }
  }
  async function toggle(id:string, kind:'like'|'save') {
    const state = states.get(id)
    if (!state || busy.has(id) || !requireUser()) return
    const current = generation
    busy.add(id)
    revisions.set(id,(revisions.get(id)||0)+1)
    errors.delete(id)
    try {
      const on = kind==='like' ? !state.liked : !state.saved
      const result = await request<{state:GameState}>(kind,{gameId:state.gameId,...(state.momentId?{momentId:state.momentId}:id.startsWith('tgpost-')?{postId:id}:{}),on})
      if ((id.startsWith('tgpost-')?result.state.postId:result.state.momentId||result.state.gameId)!==id || result.state.gameId!==state.gameId) throw Error('Mismatched game')
      if (generation === current) states.set(id,result.state)
    } catch {
      if (generation === current) errors.add(id)
    } finally {
      if (generation === current) {
        revisions.set(id,(revisions.get(id)||0)+1)
        busy.delete(id)
      }
    }
  }
  return {status, request, relationship, economy, refresh, states, busy, errors, toggle, requireUser, scope, actor}
})
