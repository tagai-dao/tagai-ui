<script setup lang="ts">
import { ref, watch } from 'vue'
import { useGameSocial } from '@/stores/gameSocial'
import { validGame, type CommunityGame } from '@/apis/communityGames'
import GameCard from '@/components/tweets/GameCard.vue'

const social = useGameSocial()
const games = ref<CommunityGame[]>([])
const next = ref<string>()
const loading = ref(false)
const failed = ref(false)
let version = 0
async function load(reset=false) {
  const current = ++version
  if (reset) {
    games.value = []
    next.value = undefined
  }
  loading.value = true
  failed.value = false
  try {
    const data = await social.request<{games:CommunityGame[],next:string|null}>('saved',{before: next.value})
    if (current!==version) return
    games.value.push(...data.games.filter(game => validGame(game) && game.interactions === true))
    next.value = data.next || undefined
  } catch {
    if (current===version) failed.value = true
  } finally {
    if (current===version) loading.value = false
  }
}
watch(() => social.scope, () => load(true), {immediate:true})
// Only discard a card on a fresh true → false transition. Cached state from
// before the user saved an item on Play must not suppress its first render.
watch(() => games.value.map(g => ({id:g.gameId,saved:social.states.get(g.gameId)?.saved})), (values,prev) => {
  const removed = values.filter(v => v.saved===false && prev.some(p=>p.id===v.id && p.saved))
  if (removed.length) games.value = games.value.filter(g=>!removed.some(v=>v.id===g.gameId))
})
</script>
<template>
  <section class="grid gap-3 pb-8">
    <GameCard v-for="game of games" :key="game.gameId" :game="game" />
    <div class="text-center py-4" role="status">
      <span v-if="loading">{{ $t('loading') }}</span>
      <button v-else-if="failed" @click="load()">{{ $t('gameHub.failed') }}</button>
      <button v-else-if="next" @click="load()">{{ $t('loadMore') }}</button>
      <span v-else-if="!games.length">{{ $t('gameHub.emptySaved') }}</span>
    </div>
  </section>
</template>
