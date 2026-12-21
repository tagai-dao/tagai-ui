<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { CommunityMiniTag, Tweet } from '@/types'
import { getCommunityTweetsWithTag } from '@/apis/api'
import { useAccountStore } from '@/stores/web3'
import { useCurationStore } from '@/stores/curation'
import { getTokenInfoOfTweets } from '@/utils/pump'
import TweetItem from '@/components/tweets/TweetItem.vue'
import SpaceItem from '@/components/tweets/SpaceItem.vue'
import PostButtonGroup from '@/components/tweets/PostButtonGroup.vue'

const props = defineProps<{ appData: CommunityMiniTag }>()
const accStore = useAccountStore()
const curation = useCurationStore()
const router = useRouter()
const rows = ref<Tweet[]>([])
const loading = ref(false)
const failed = ref(false)
const finished = ref(false)
const refreshing = ref(false)
let page = 0
let request = 0

function open(tweet:Tweet) {
  curation.currentSelectedTweet = tweet
  router.push('/bsc/' + (tweet.spaceId ? 'space-detail/' : 'post-detail/') + encodeURIComponent(tweet.tweetId))
}

async function load(reset = false) {
  if (!reset && (loading.value || finished.value)) return
  const current = ++request
  if (reset) {
    page = 0
    rows.value = []
    finished.value = false
  }
  loading.value = true
  failed.value = false
  try {
    const {tick, tag} = props.appData
    const data = await getCommunityTweetsWithTag(tick, tag, page, accStore.getAccountInfo?.twitterId)
    if (!Array.isArray(data)) throw new Error('Invalid posts')
    if (current !== request) return
    const enriched = await getTokenInfoOfTweets(data, true).catch(() => data)
    if (current !== request) return
    rows.value = [...new Map([...rows.value,...enriched].map(item => [item.tweetId,item])).values()]
    page++
    finished.value = data.length < 30
  } catch {
    if (current === request) failed.value = true
  } finally {
    if (current === request) refreshing.value = loading.value = false
  }
}
watch([() => props.appData, () => accStore.getAccountInfo?.twitterId], () => load(true), { immediate:true })
</script>

<template>
  <van-pull-refresh v-model="refreshing" @refresh="load(true)" :loading-text="$t('loading')"
    :pulling-text="$t('pullToRefreshData')" :loosing-text="$t('releaseToRefresh')">
    <van-list :loading="loading" :finished="finished || failed" :immediate-check="false" @load="load()">
      <component v-for="tweet in rows" :key="tweet.tweetId" :is="tweet.spaceId ? SpaceItem : TweetItem"
        :tweet="tweet" class="mb-2 rounded-2xl bg-surface" @click.stop="open(tweet)">
        <template #tweet-action-bar><PostButtonGroup @click.stop :tweet="tweet" /></template>
      </component>
    </van-list>
    <button v-if="failed" class="w-full p-3" @click="load()">{{ $t('gameHub.failed') }}</button>
    <span v-else-if="finished" class="block p-3 text-center text-grey-64">{{ $t('noMore') }}</span>
    <button v-else-if="!loading" class="w-full p-3" @click="load()">{{ $t('loadMore') }}</button>
  </van-pull-refresh>
</template>
