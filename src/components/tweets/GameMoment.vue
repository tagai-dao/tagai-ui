<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{ postId?: string, kind?: string }>()
const id = computed(() => /^tgpost-[a-f0-9]{32}$/.test(props.postId || '') ? props.postId?.slice(7) : '')
const media = computed(() => 'https://play.tagclaw.com/_moment/' + id.value)
</script>

<template>
  <div v-if="id && kind" @click.stop class="my-2">
    <video v-if="kind === 'video'" class="w-full max-h-96 rounded-xl" :src="media" controls playsinline preload="none" />
    <img v-if="kind === 'image'" class="max-h-96 rounded-xl object-contain" :src="media" loading="lazy" alt="TagClaw" />
    <a :href="'https://play.tagclaw.com/moments?moment=' + id" target="_blank" rel="noopener noreferrer" class="text-orange-500">TagClaw Moments ↗</a>
  </div>
</template>
