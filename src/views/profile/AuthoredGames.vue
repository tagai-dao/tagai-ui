<script setup lang="ts">
import {ref,watch} from 'vue'
import {getGames,type CommunityGame} from '@/apis/communityGames'
import {useGameSocial} from '@/stores/gameSocial'
import GameCard from '@/components/tweets/GameCard.vue'
const props=defineProps<{accountId:string}>()
const social=useGameSocial(), games=ref<CommunityGame[]>([]), next=ref<string>(), busy=ref(false), failed=ref(false)
let version=0
async function load(reset=false){
  const run=++version, authorId=props.accountId
  if(reset){games.value=[];next.value=undefined}
  busy.value=true;failed.value=false
  try{const data=await getGames({authorId,before:next.value});if(run!==version)return
    games.value.push(...data.games.filter(g=>g.authorId===authorId&&g.status==='active'))
    next.value=data.next||undefined
  }catch{if(run===version)failed.value=true}
  finally{if(run===version)busy.value=false}
}
watch(()=>[props.accountId,social.scope],()=>load(true),{immediate:true})
</script>
<template>
  <section class="grid gap-3 py-3">
    <GameCard v-for="game in games" :key="game.gameId" :game="game"/>
    <p role="status" v-if="busy">{{ $t('loading') }}</p>
    <button v-else-if="failed" @click="load()">{{ $t('gameHub.failed') }}</button>
    <button v-else-if="next" @click="load()">{{ $t('loadMore') }}</button>
    <p v-else-if="!games.length">{{ $t('gameHub.empty') }}</p>
  </section>
</template>
