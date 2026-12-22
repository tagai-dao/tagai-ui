<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useChainStore } from '@/stores/chain'
import { getGame, type CommunityGame } from '@/apis/communityGames'
import GameCard from '@/components/tweets/GameCard.vue'
import GameDiscussion from '@/components/tweets/GameDiscussion.vue'
import GameEconomyPanel, {type GameEconomyState} from '@/components/tweets/GameEconomyPanel.vue'

import {useGameSocial} from '@/stores/gameSocial'
const social=useGameSocial()
const manage=computed(()=>route.name==='studio-game-economy')
const route = useRoute()
const chain = useChainStore()
const game = ref<CommunityGame>()
const economy=ref<GameEconomyState>()
const state = ref<'loading'|'ready'|'missing'|'error'>('loading')
let request = 0
async function load() {
  const current = ++request
  game.value = undefined
  economy.value=undefined
  if ((!manage.value && route.name !== 'game-community') || chain.activeChainId !== 56) return
  state.value = 'loading'
  try {
    const result = await getGame(String(route.params.gameId))
    if (current !== request) return
    if (!manage.value && result.tick !== route.params.id && result.originTick !== route.params.id) {
      state.value = 'missing'
      return
    }
    state.value = 'ready'
    game.value = result
    if (!manage.value && result.economyFeature) {
      const info=await social.status(result.gameId).catch(()=>undefined)
      if(current===request)economy.value=info
    }
  } catch (error) {
    if (current === request) state.value = (error as {status?:number}).status === 404 ? 'missing' : 'error'
  }
}
watch([() => social.scope, () => route.fullPath, () => chain.activeChainId], load, { immediate:true })
</script>

<template>
  <main class="h-full overflow-y-auto p-3">
    <section class="max-w-3xl mx-auto space-y-4 pb-8">
      <RouterLink v-if="!manage" class="font-semibold text-sm" :to="{name:'tag-detail',params:{chain:'bsc',id:route.params.id},query:{tab:'play',play:'games'}}">
        ← #{{ route.params.id }} / {{ $t('gameHub.games') }}
      </RouterLink>
      <GameCard v-if="game" :game="game" detail />
      <button v-else-if="state==='error'" class="block w-full p-3" @click="load">{{ $t('gameHub.failed') }}</button>
      <p v-else role="status">{{ $t(state==='missing'?'gameHub.notFound':'loading') }}</p>
      <GameEconomyPanel v-if="manage && game?.economyFeature&&game.status==='active'" :game="game" @state="economy=$event" @upgraded="load"/>
      <GameDiscussion v-if="!manage && game?.interactions === true && game.status==='active'" :game="game" :economy="economy" :key="game.gameId" />
    </section>
  </main>
</template>
