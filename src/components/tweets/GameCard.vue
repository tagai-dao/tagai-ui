<script setup lang="ts">
import { gamePath, type CommunityGame } from '@/apis/communityGames'
import GameActions from './GameActions.vue'
defineProps<{game: CommunityGame, detail?: boolean}>()
</script>

<template>
  <article class="game-card bg-surface border border-grey-6f/20 rounded-2xl p-4" @click.stop>
    <div class="flex items-center gap-3">
      <div class="game-icon bg-gradient-primary rounded-xl shrink-0 p-3" aria-hidden="true">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.7" stroke-linecap="round">
          <path d="M8 5h8c3 0 4 2 5 7s1 7-1 7c-1 0-3-1-5-4H9c-2 3-4 4-5 4-2 0-2-2-1-7s2-7 5-7Z"/>
          <path d="M6 10h4M8 8v4M15 11h.2M17 9h.2"/>
        </svg>
      </div>
      <div class="min-w-0">
        <h3 class="font-bold text-lg">{{ game.title }}</h3>
        <p class="text-grey-64 text-sm">#{{ game.tick }} · {{ $t('gameHub.author') }}
          <RouterLink v-if="game.relationships" class="underline" :to="'/bsc/social-user/'+game.authorId">@{{ game.url.split('/')[3] }}</RouterLink>
          <span v-else>@{{ game.url.split('/')[3] }}</span>
        </p>
      </div>
    </div>
    <p v-if="game.description" class="mt-3 whitespace-pre-wrap text-sm" :class="{'line-clamp-3':!detail}">{{ game.description }}</p>
    <div class="mt-4 flex flex-wrap items-center gap-3 text-sm font-semibold">
      <a v-if="game.status === 'active'" class="bg-gradient-primary rounded-full py-2 px-4 text-white" target="_blank" rel="noopener noreferrer" :href="game.url">▶ {{ $t('gameHub.play') }}</a>
      <span v-else class="text-grey-64">{{ $t('gameHub.offline') }}</span>
      <RouterLink v-if="!detail" class="hover:underline" :to="gamePath(game)">{{ $t('gameHub.community') }} →</RouterLink>
      <RouterLink v-else class="hover:underline" :to="'/bsc/post-detail/'+game.rootPostId">{{ $t('gameHub.root') }} →</RouterLink>
    </div>
    <GameActions v-if="game.interactions === true && game.status==='active'" :game="game" :detail="detail" />
  </article>
</template>

<style scoped>
.game-card { overflow-wrap: anywhere; }
</style>
