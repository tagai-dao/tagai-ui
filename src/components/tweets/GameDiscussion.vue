<script setup lang="ts">
import GameMoment from "./GameMoment.vue"
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAccount } from '@/composables/useAccount'
import { OP_CONSUME } from '@/config'
import type { CommunityGame } from '@/apis/communityGames'
import { useGameSocial } from '@/stores/gameSocial'
import GameCurate from './GameCurate.vue'
import type {GameEconomyState} from './GameEconomyPanel.vue'

type Entry = {
  seq: string, alias: string, body: string, created: number, author: boolean,
  canDelete: boolean, mine?:boolean, legacy?: boolean, replies?: Entry[], contentType?:string, videoUrl?:string,momentKind?:string,postTick?:string
  repliesNext?: string|null, replyPage?: 'loading'|'error'
}
const props = defineProps<{game:CommunityGame,economy?:GameEconomyState}>()
const route = useRoute()
const { t } = useI18n()
const { updateVPOP } = useAccount()
const social = useGameSocial()
const rows = ref<Entry[]>([])
const before = ref<string>()
const loading = ref(false)
const failed = ref(false)
const pending = ref(false)
const editor = ref<HTMLTextAreaElement>()
const discussion = ref<HTMLElement>()
const message = ref('')
const contentType=ref<'comment'|'guide'|'video'|'devlog'>('comment')
const videoUrl=ref('')
const reply = ref<Entry>()
const cost = computed(() => reply.value ? OP_CONSUME.REPLY : OP_CONSUME.POST)
const syncX = ref(false)
const xNotice = ref('')
const intent = ref('')
const actionFailed = ref(false)
let epoch = 0
let read = 0
let attempt: { fingerprint:string, id:string } | undefined

function focusDiscussion() {
  if (route.hash === '#discussion') nextTick(() => discussion.value?.scrollIntoView({block:'start'}))
}
watch(() => route.hash, focusDiscussion, {immediate:true})

async function load(reset=false) {
  const current = ++read
  loading.value = true
  failed.value = false
  if (reset) {
    before.value = undefined
    rows.value = []
  }
  try {
    const result = await social.request<{rows:Entry[],next:string|null}>('comments', {
      gameId:props.game.gameId,before:before.value
    })
    if (current!==read) return
    rows.value = [...new Map([...rows.value,...result.rows].map(r => [r.seq,r])).values()]
    before.value = result.next || undefined
  } catch {
    if (current===read) failed.value = true
  } finally {
    if (current===read) loading.value = false
  }
}

async function earlier(row: Entry) {
  if (!row.repliesNext || row.replyPage === 'loading') return
  const current = epoch
  row.replyPage = 'loading'
  try {
    const page = await social.request<{rows:Entry[],next:string|null}>('replies', {
      gameId:props.game.gameId, parentId:row.seq, before:row.repliesNext
    })
    if (current!==epoch || !rows.value.includes(row)) return
    row.replies = [...new Map([...page.rows,...(row.replies || [])].map(r=>[r.seq,r])).values()]
    row.repliesNext = page.next
    row.replyPage = undefined
  } catch {
    if (current===epoch) row.replyPage = 'error'
  }
}

function resetForm() {
  message.value = ''
  contentType.value='comment'
  videoUrl.value=''
  syncX.value = false
  xNotice.value = ''
  reply.value = undefined
  attempt = undefined
}
watch([() => props.game.gameId, () => social.scope], () => {
  epoch++
  resetForm()
  pending.value = actionFailed.value = false
  intent.value = ''
  load(true)
}, {immediate:true})
onUnmounted(() => { epoch++; read++ })

function target(row?: Entry) {
  reply.value = row
  contentType.value='comment'
  videoUrl.value=''
  syncX.value = false
  xNotice.value = ''
  editor.value?.focus()
}

function unavailableX(bound?: boolean) {
  syncX.value = false
  xNotice.value = bound === false ? 'gameHub.xUnbound' : 'gameHub.xUnknown'
}

async function checkX() {
  intent.value = xNotice.value = ''
  if (!syncX.value) return
  if (!social.requireUser()) {
    syncX.value = false
    return
  }
  const current = epoch
  pending.value = true
  xNotice.value = 'gameHub.xChecking'
  try {
    const { xBound } = await social.request<{xBound:boolean}>('xBinding', {gameId:props.game.gameId})
    if (current !== epoch) return
    if (xBound !== true) unavailableX(xBound)
    else xNotice.value = ''
  } catch {
    if (current === epoch) unavailableX()
  } finally {
    if (current === epoch) pending.value = false
  }
}

async function submit(remove?: Entry) {
  if (pending.value || !social.requireUser()) return
  const body = message.value.trim()
  if (remove ? !window.confirm(t('gameHub.confirm')) : !body || body.length > 500) return
  const current = epoch
  pending.value = true
  actionFailed.value = false
  intent.value = ''
  const gameId = props.game.gameId
  try {
    if (remove) {
      await social.request('remove',{gameId,seq:remove.seq})
      if (current !== epoch) return
      if (reply.value?.seq === remove.seq) target()
    } else {
      const parentId = reply.value?.seq
      const category=parentId?'comment':contentType.value
      const video=category==='video'?videoUrl.value.trim():undefined
      const fingerprint = JSON.stringify([parentId,body,category,video])
      if (attempt?.fingerprint !== fingerprint) attempt = {fingerprint,id:crypto.randomUUID()}
      const requestX = syncX.value
      const result = await social.request<{xBound?:boolean}>(parentId?'reply':'comment',{
        gameId,body,parentId,requestId:attempt.id,requireXBinding:requestX,contentType:category,videoUrl:video
      })
      if (current !== epoch) return
      if (requestX && result.xBound !== true) return unavailableX(result.xBound)
      resetForm()
      void updateVPOP().catch(()=>{})
      if (requestX) {
        // A blocked popup leaves the user an explicit, retryable X intent link.
        intent.value = 'https://x.com/intent/post?' + new URLSearchParams({text:body,url:props.game.url})
        try { window.open(intent.value,'_blank','noopener,noreferrer') } catch { /* Keep the fallback link. */ }
      }
    }
    social.refresh(gameId)
    await load(true)
  } catch {
    if (current===epoch) actionFailed.value = true
  } finally {
    if (current===epoch) pending.value = false
  }
}
</script>

<template>
  <section id="discussion" ref="discussion" class="space-y-3">
    <h2 class="font-bold text-lg">{{ $t('gameHub.discussion') }}</h2>
    <form class="rounded-2xl p-4 bg-surface space-y-3" @submit.prevent="submit()">
      <p v-if="reply">{{ $t('gameHub.reply') }} @{{ reply.alias }}
        <button type="button" class="underline" :disabled="pending" @click="target()">{{ $t('gameHub.cancel') }}</button>
      </p>
      <div v-if="game.economyFeature&&!reply" class="flex gap-2 flex-wrap">
        <select v-model="contentType" :disabled="pending" :aria-label="$t('gameEconomy.contentType')">
          <option v-for="kind in (['comment','guide','video','devlog'] as const).filter(k=>k!=='devlog'||economy?.owner)" :key="kind" :value="kind">{{ $t('gameEconomy.'+kind) }}</option>
        </select>
        <input v-if="contentType==='video'" v-model="videoUrl" type="url" maxlength="512" required :disabled="pending" :placeholder="$t('gameEconomy.videoUrl')" />
      </div>
      <textarea ref="editor" v-model="message" class="w-full rounded-xl bg-surface-2 p-3 border border-grey-6f/20"
        :disabled="pending" maxlength="500" rows="3" :aria-label="$t('gameHub.message')" :placeholder="$t('gameHub.message')" />
      <div class="flex flex-wrap items-center gap-3">
        <label class="flex items-center gap-2">
          <input type="checkbox" v-model="syncX" :disabled="pending" @change="checkX" />{{ $t('gameHub.sync') }}
        </label>
        <span class="ml-auto text-sm text-grey-64">{{ message.length }}/500</span>
        <button type="submit" class="rounded-full px-4 py-2 text-white bg-gradient-primary disabled:opacity-60"
          :disabled="pending || !message.trim()">{{ $t('gameHub.send') }} · {{ cost }} OP</button>
      </div>
      <p class="text-xs text-grey-64"><span v-if="!reply">{{ $t('gameHub.public') }}</span> <span v-if="syncX && !xNotice">{{ $t('gameHub.xHint') }}</span></p>
      <p v-if="xNotice" role="status" class="text-sm">{{ $t(xNotice) }}</p>
      <a v-if="intent" :href="intent" target="_blank" rel="noopener noreferrer" class="underline">{{ $t('gameHub.intent') }} ↗</a>
      <p v-if="actionFailed" role="alert">{{ $t('gameHub.error') }}</p>
    </form>
    <article v-for="row in rows" :key="row.seq" class="rounded-2xl bg-surface p-4 space-y-3">
      <div v-for="item in [row,...(row.replies||[])]" :key="item.seq" :class="{'ml-4 pl-3 border-l border-grey-6f/20':item!==row}">
        <div class="text-sm flex flex-wrap items-center gap-2">
          <strong>{{ item.alias }}</strong>
          <span v-if="item.author">{{ $t('gameHub.author') }}</span>
          <span v-if="item.contentType&&item.contentType!=='comment'" class="font-semibold">{{ $t('gameEconomy.'+item.contentType) }}</span>
          <time class="text-grey-64">{{ new Date(item.created*1000).toLocaleString() }}</time>
          <button v-if="item===row && !item.legacy" class="ml-auto" :disabled="pending" @click="target(row)">{{ $t('gameHub.reply') }}</button>
          <button v-if="item.canDelete" :disabled="pending" @click="submit(item)">{{ $t('gameHub.remove') }}</button>
        </div>
        <p class="whitespace-pre-wrap break-words mt-1">{{ item.body }}</p>
        <GameMoment :post-id="item.seq" :kind="item.momentKind" />
        <a v-if="item.videoUrl&&item.videoUrl.startsWith('https://')" :href="item.videoUrl" target="_blank" rel="noopener noreferrer">{{ $t('gameEconomy.video') }} ↗</a>
        <GameCurate v-if="item===row&&!item.legacy&&!item.mine&&economy?.active&&item.postTick===economy.tick"
          :game-id="game.gameId" :post-id="item.seq" :registered="economy.steemRegistered"/>
        <button v-if="item===row && row.repliesNext" class="text-sm mt-3 ml-4 underline"
          :disabled="row.replyPage==='loading'" @click="earlier(row)">
          {{ $t(row.replyPage==='loading'?'loading':row.replyPage==='error'?'gameHub.failed':'gameHub.earlier') }}
        </button>
      </div>
    </article>
    <div role="status" class="p-3 text-center">
      <span v-if="loading">{{ $t('loading') }}</span>
      <button v-else-if="failed" @click="load()">{{ $t('gameHub.failed') }}</button>
      <button v-else-if="before" @click="load()">{{ $t('loadMore') }}</button>
      <span v-else-if="!rows.length">{{ $t('gameHub.emptyDiscussion') }}</span>
    </div>
  </section>
</template>
