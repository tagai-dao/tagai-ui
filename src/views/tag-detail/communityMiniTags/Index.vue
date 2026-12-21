<script setup lang="ts">
import { ref, watch } from 'vue'
import { getCommunityMiniTags } from '@/apis/api'
import { gamePath } from '@/apis/communityGames'
import type { CommunityMiniTag } from '@/types'
import CommonTags from './CommonTags.vue'

const props = defineProps<{ tick: string }>()
const selected = ref<CommunityMiniTag>()
const tags = ref<CommunityMiniTag[]>([])
const failed = ref(false)
const loading = ref(false)
let request = 0
async function load() {
  const current = ++request
  tags.value = []
  selected.value = undefined
  loading.value = true
  failed.value = false
  try {
    const data = await getCommunityMiniTags(props.tick)
    if (request !== current) return
    if (!Array.isArray(data)) throw new Error('Invalid tags')
    tags.value = data.filter(t => t.type !== 3 || /^[a-f0-9]{64}$/.test(t.gameId))
    selected.value = tags.value.find(t => t.type !== 3)
  } catch {
    if (request === current) failed.value = true
  } finally {
    if (request === current) loading.value = false
  }
}
watch(() => props.tick, load, { immediate: true })
</script>

<template>
  <section class="grid gap-3">
    <div v-if="loading" role="status">{{ $t('loading') }}</div>
    <button v-else-if="failed" @click="load">{{ $t('gameHub.failed') }}</button>
    <p v-else-if="!tags.length" class="text-center py-6 text-grey-64">{{ $t('gameHub.emptyTags') }}</p>
    <nav class="flex flex-wrap gap-2">
      <template v-for="tag in tags" :key="tag.id">
        <RouterLink v-if="tag.type===3 && tag.gameId" class="rounded-full py-2 px-3 bg-surface break-all"
          :to="gamePath({tick:tag.tick,gameId:tag.gameId})">{{ tag.name }} →</RouterLink>
        <button v-else class="rounded-full py-2 px-3 break-all" :aria-pressed="tag.id===selected?.id"
          :class="tag.id===selected?.id?'bg-gradient-primary text-white':'bg-surface'"
          @click="selected = tag">{{ tag.name }}</button>
      </template>
    </nav>
    <CommonTags v-if="selected" :key="selected.id" :app-data="selected" />
  </section>
</template>
