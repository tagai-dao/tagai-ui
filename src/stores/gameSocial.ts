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
  let generation = 0

  watch(scope, () => {
    generation++
    states.clear()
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
      const moments = ids[0].length===32
      const gameIds:string[]=[]
      while(ids.length && gameIds.length<50 && (ids[0].length===32)===moments) gameIds.push(ids.shift()!)
      const expected = new Map(gameIds.map(id => [id, revisions.get(id)]))
      const data = await request<{states:GameState[]}>('state', moments?{momentIds:gameIds}:{gameIds}).catch(()=>null)
      if (generation !== current) return
      for (const id of gameIds) {
        if (expected.get(id)!==revisions.get(id) || busy.has(id)) continue
        const state = data?.states?.find(s => (s.momentId||s.gameId)===id)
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
      const result = await request<{state:GameState}>(kind,{gameId:state.gameId,momentId:state.momentId,on})
      if ((result.state.momentId||result.state.gameId)!==id || result.state.gameId!==state.gameId) throw Error('Mismatched game')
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
  return {request, relationship, economy, refresh, states, busy, errors, toggle, requireUser, scope, actor}
})
