<script setup lang="ts">
import { computed, watch, onActivated } from 'vue'
import { gamePath, type CommunityGame } from '@/apis/communityGames'
import { useGameSocial } from '@/stores/gameSocial'

const props = defineProps<{game: CommunityGame, detail?:boolean}>()
const social = useGameSocial()
const key = computed(() => props.game.momentKind && props.game.postId ? props.game.postId.slice(7) : props.game.gameId)
const state = computed(() => social.states.get(key.value))
const disabled = computed(() => social.busy.has(key.value))
const refresh = () => social.refresh(key.value)
watch([() => key.value, () => social.scope], refresh, {immediate:true})
onActivated(refresh)
</script>
<template>
  <div class="actions flex gap-4 mt-4 flex-wrap text-sm border-t border-grey-6f/20 pt-2">
    <button v-if="social.errors.has(key)" @click="refresh">{{ $t('gameHub.failed') }}</button>
    <template v-else-if="state">
      <button :aria-pressed="!!state.liked" :disabled="disabled" @click="social.toggle(key,'like')">
        {{ state.liked ? '♥' : '♡' }} {{ $t('gameHub.like') }} {{ state.likeCount }}
      </button>
      <button :aria-pressed="!!state.saved" :disabled="disabled" @click="social.toggle(key,'save')">
        {{ state.saved ? '★' : '☆' }} {{ $t('gameHub.save') }} {{ state.saveCount }}
      </button>
      <a v-if="game.momentKind" :href="'https://play.tagclaw.com/moments?moment='+key" target="_blank" rel="noopener noreferrer">{{ $t('gameHub.discussion') }} {{ state.commentCount }}</a>
      <a v-else-if="detail" href="#discussion">{{ $t('gameHub.discussion') }} {{ state.commentCount }}</a>
      <RouterLink v-else :to="gamePath(game)+'#discussion'">{{ $t('gameHub.discussion') }} {{ state.commentCount }}</RouterLink>
    </template>
    <span v-else>{{ $t('loading') }}</span>
  </div>
</template>
<style scoped>
.actions > * { padding: .4rem 0; }
.actions [aria-pressed="true"] { color: #ee8226; font-weight: 600; }
</style>
