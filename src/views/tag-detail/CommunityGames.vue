<script setup lang="ts">
import { ref, watch } from 'vue'
import { getGames, type CommunityGame } from '@/apis/communityGames'
import GameCard from '@/components/tweets/GameCard.vue'

const props = defineProps<{tick:string, page:Awaited<ReturnType<typeof getGames>>}>()
const games = ref<CommunityGame[]>([])
const loading = ref(false)
const failed = ref(false)
const next = ref<string>()
let request = 0
async function load() {
  const current = ++request
  loading.value = true
  failed.value = false
  try {
    const page = await getGames({tick:props.tick, before:next.value})
    if (request !== current) return
    games.value = Array.from(new Map([...games.value, ...page.games].map(g => [g.gameId, g])).values())
    next.value = page.next || undefined
  } catch {
    if (request === current) failed.value = true
  } finally {
    if (request === current) loading.value = false
  }
}
watch(() => props.page, page => {
  request++
  failed.value = loading.value = false
  games.value = page.games
  next.value = page.next || undefined
}, { immediate:true })
</script>

<template>
  <section class="grid gap-3 pb-10">
    <GameCard v-for="game of games" :key="game.gameId" :game="game" />
    <div class="text-center p-3 text-grey-64" role="status">
      <span v-if="loading">{{ $t('loading') }}</span>
      <button v-else-if="failed" @click="load">{{ $t('gameHub.failed') }}</button>
      <button v-else-if="next" @click="load">{{ $t('loadMore') }}</button>
      <span v-else-if="!games.length">{{ $t('gameHub.empty') }}</span>
    </div>
  </section>
</template>
