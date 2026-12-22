<script setup lang="ts">

import BackHeader from "@/layout/BackHeader.vue";
import TweetItem from "@/components/tweets/TweetItem.vue";
import PostButtonGroup from "@/components/tweets/PostButtonGroup.vue";
import Comments from "@/components/tweets/Comments.vue";
import {onUnmounted, ref, watch} from "vue";
import CuratorsList from "@/components/tweets/CuratorsList.vue";
import { useCurationStore } from "@/stores/curation"
import { useCommunityStore } from "@/stores/community"
import { useRoute, useRouter } from "vue-router";
import { getCommunityDetail, getTweetById } from "@/apis/api";
import { useAccountStore } from "@/stores/web3";
import CommerceBtn from "@/components/tweets/CommerceBtn.vue";
import { getTokenInfoOfTweets } from "@/utils/pump";
import FeedTokenDetailSheet from '@/components/feed/FeedTokenDetailSheet.vue'
import FeedTokenTradeSheet from '@/components/feed/FeedTokenTradeSheet.vue'
import type { FeedTokenSheetAsset } from '@/types'
import { useChainStore } from '@/stores/chain'
import { getChainPath } from '@/config/chains'
import { gamePost } from '@/apis/communityGames'

const curatorsModalVisible = ref(false)
const selectedFeedToken = ref<FeedTokenSheetAsset | null>(null)
const showFeedTokenSheet = ref(false)
const showFeedTradeSheet = ref(false)
const router = useRouter()
const route = useRoute()

const curationStore = useCurationStore()
const accStore = useAccountStore()
const comStore = useCommunityStore()

function openFeedTokenSheet(asset: FeedTokenSheetAsset) {
  selectedFeedToken.value = asset
  showFeedTradeSheet.value = false
  showFeedTokenSheet.value = true
}

function openBuy() {
  showFeedTradeSheet.value = true
}

watch(showFeedTokenSheet, visible => {
  if (!visible) showFeedTradeSheet.value = false
})

const chainStore = useChainStore()
let postRun = 0
onUnmounted(() => { postRun++ })
watch(() => [route.params.id, chainStore.activeChainId], async () => {
  const run = ++postRun
  if (route.name !== 'post-detail') return
  showFeedTokenSheet.value = false
  showFeedTradeSheet.value = false
  const tweetId = route.params.id;
  if (typeof(tweetId) !== 'string') {
    router.replace('/')
    return;
  }
  if (curationStore.currentSelectedTweet?.tweetId !== tweetId) {
    curationStore.currentSelectedTweet = null
  }
  try {
  const post: any = await getTweetById(tweetId, accStore.getAccountInfo?.twitterId)
  if (run !== postRun) return
  if (!post?.tweetId) throw new Error('Post unavailable')
  curationStore.currentSelectedTweet = post
  if (!curationStore.currentSelectedTweet?.tick) return

  if (comStore.currentSelectedCommunity?.tick !== post.tick) {
    const community = await getCommunityDetail(post.tick)
    if (run !== postRun) return
    comStore.currentSelectedCommunity = community as any
  }

  if (curationStore.currentSelectedTweet.spaceId) {
    router.replace({path:getChainPath(chainStore.activeChainId, '/space-detail/' + tweetId),query:route.query})
  }

  let ts = await getTokenInfoOfTweets([curationStore.currentSelectedTweet!])
  if (run === postRun) curationStore.currentSelectedTweet = ts[0]
  } catch {
    if (run === postRun && typeof route.query.blink === 'string') {
      await router.replace({path:getChainPath(chainStore.activeChainId, `/commerce/${encodeURIComponent(route.query.blink)}`),query:{preview:'1'}})
    }
  }
}, {immediate:true})

</script>

<template>
  <div class="h-full overflow-hidden flex flex-col gap-3" v-if="curationStore.currentSelectedTweet?.tweetId">
    <BackHeader class="px-3">
      <template #title>
        <div class="text-lg font-semibold text-black-19 ">
          #{{ curationStore.currentSelectedTweet.tick }}
        </div>
      </template>
    </BackHeader>
    <div class="flex-1 overflow-auto px-3 pb-3 flex flex-col gap-2" id="comment-list-scroller">
      <!-- <div class="flex items-center gap-2">
        <div class="w-4 h-4 bg-green-normal rounded-full"></div>
        <div class="text-base flex-1">
          #{{ curationStore.currentSelectedTweet.tick }} • Market cap $50,409.00
        </div>
      </div> -->
      <div class="bg-white rounded-2xl py-2">
        <TweetItem game-detail
          :tweet="curationStore.currentSelectedTweet"
          :multiline="true"
          @open-token-details="openFeedTokenSheet"
        >
          <template #tweet-action-bar>
            <PostButtonGroup :tweet="curationStore.currentSelectedTweet"/>
          </template>
          <template #tweet-trade>
            <CommerceBtn :tweet="curationStore.currentSelectedTweet"/>
          </template>
        </TweetItem>
      </div>
      <!-- shadow-insert-white：亮色白底 / 暗色由 main.css 翻成 surface；文字用 text-content 跟随主题 -->
      <div v-if="curationStore.currentSelectedTweet.curateCount" class="border-[1px] gradient-border bg-gradient-purple shadow-insert-white h-[50px] min-h-[50px] rounded-full
                  flex items-center justify-between px-4 mt-3 text-content">
        <span>{{$t('postView.curatedCount', {count: curationStore.currentSelectedTweet.curateCount})}}</span>
        <div class="flex items-center gap-2">
          <div class="flex">
            <!-- <div class="border-[1px] border-white rounded-full bg-gray-400 w-8 h-8 z-30">
              <img src="" alt="">
            </div>
            <div class="border-[1px] border-white rounded-full bg-gray-400 w-8 h-8 z-20 -ml-2">
              <img src="" alt="">
            </div>
            <div class="border-[1px] border-white rounded-full bg-gray-400 w-8 z-10 -ml-2">
              <img src="" alt="">
            </div> -->
          </div>
          <button class="flex items-center gap-1.5" @click="curatorsModalVisible=true">
            <span>{{ $t('more') }}</span>
            <!-- 箭头 SVG 为深色 fill，暗色下 invert 保证可见 -->
            <img class="w-4 h-4 min-w-4 dark:invert" src="~@/assets/icons/icon-arrow-forward.svg" alt="">
          </button>
        </div>
      </div>
      <template v-if="!gamePost.test(curationStore.currentSelectedTweet.tweetId)">
        <div class="text-h5 mt-2 px-3">{{$t('postView.comments')}}</div>
        <Comments />
      </template>
    </div>
    <el-dialog v-model="curatorsModalVisible"
               modal-class="overlay-white"
               class="max-w-[500px] rounded-[20px] bg-grey-f4"
               width="90%" :show-close="false" align-center destroy-on-close>
      <CuratorsList :tweet="curationStore.currentSelectedTweet"/>
    </el-dialog>
    <FeedTokenDetailSheet v-model="showFeedTokenSheet" :asset="selectedFeedToken" @buy="openBuy" />
    <FeedTokenTradeSheet v-model="showFeedTradeSheet" :asset="selectedFeedToken" />
  </div>
</template>

<style scoped>

</style>
