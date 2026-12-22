<script setup lang="ts">
import {computed,watch,ref,onActivated,onUnmounted} from 'vue'
import type {CommunityGame} from '@/apis/communityGames'
import type {Tweet} from '@/types'
import {useGameSocial} from '@/stores/gameSocial'
import type {GameEconomyState} from './GameEconomyPanel.vue'
import TweetBtnReply from './TweetBtnReply.vue'
import TweetShare from './TweetShare.vue'
import TweetMoreActions from './TweetMoreActions.vue'
import GameCurate from './GameCurate.vue'

const props=defineProps<{game:CommunityGame,tweet:Tweet,mine?:boolean}>()
const emit=defineEmits<{replied:[]}>()
const social=useGameSocial()
const key=computed(()=>props.tweet.tweetId===props.game.rootPostId?props.game.gameId:props.tweet.tweetId)
const state=computed(()=>social.states.get(key.value))
const policy=ref<GameEconomyState>()
const refresh=()=>social.refresh(key.value)
let delayed:ReturnType<typeof setTimeout>
function curated(){
  refresh()
  clearTimeout(delayed)
  const id=key.value,scope=social.scope
  delayed=setTimeout(()=>{if(id===key.value&&scope===social.scope)refresh()},8000)
}
onUnmounted(()=>clearTimeout(delayed))
watch([key,()=>social.scope,()=>props.game.economyFeature],async(_,__,cleanup)=>{
  refresh()
  policy.value=undefined
  let current=true
  cleanup(()=>{current=false})
  if(props.game.economyFeature){
    const result=await social.status(props.game.gameId).catch(()=>undefined)
    if(current)policy.value=result
  }
},{immediate:true})
onActivated(refresh)
const canCurate=computed(()=>{
  const day=state.value?.dayNumber??props.tweet.dayNumber
  return policy.value?.active && policy.value.tick===props.tweet.tick && !props.mine && !state.value?.mine &&
    (!social.actor || social.actor!==props.tweet.twitterId) && !state.value?.isSettled &&
    (!day || Number(day)+3>Date.now()/86400000)
})
</script>
<template>
  <div class="game-post-actions flex justify-between flex-wrap px-2 py-3 items-center gap-3 flex-1 max-w-425px border-t mt-3" @click.stop>
    <button v-if="social.errors.has(key)" @click="refresh">{{ $t('gameHub.failed') }}</button>
    <template v-else-if="state">
      <TweetBtnReply :tweet="{...tweet,replyCount:state.commentCount}" :game-id="game.gameId" @game-replied="refresh();emit('replied')" />
      <button v-for="kind in (['like','save'] as const)" :key="kind" class="flex items-center gap-1 p-2 -m-2 text-sm font-bold text-grey-bd"
        :aria-label="$t('gameHub.'+kind)" :title="$t('gameHub.'+kind)" :disabled="social.busy.has(key)"
        :aria-pressed="kind==='like'?state.liked:state.saved" @click="social.toggle(key,kind)">
        <i v-if="kind==='like'" class="w-6 h-6" :class="state.liked?'btn-icon-like-active':'btn-icon-like'"/>
        <i-ep-star-filled v-else-if="state.saved" class="w-6 h-6"/>
        <i-ep-star v-else class="w-6 h-6"/>
        {{ kind==='like'?state.likeCount:state.saveCount }}
      </button>
      <TweetShare :tweet="tweet"/>
      <TweetMoreActions :tweet="tweet"/>
      <GameCurate v-if="canCurate" compact :curated="state.curated" :count="state.curatorCount" :game-id="game.gameId" :post-id="tweet.tweetId" :registered="!!policy?.steemRegistered" @curated="curated"/>
    </template>
    <span v-else role="status">{{ $t('loading') }}</span>
  </div>
</template>
<style scoped>
button[aria-pressed=true]{color:#ee8226}
</style>
