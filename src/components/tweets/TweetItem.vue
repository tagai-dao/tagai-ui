<script setup lang="ts">
import {computed, onMounted, onUnmounted, type PropType, ref, watch} from 'vue'
import { formatAmount, formatPrice, parseTimestamp } from '@/utils/helper';
import { formatTokenAmount, formatUsd } from '@/utils/format';
// import { buildAssetId } from '@/utils/eth/ipShare'
import UserAvatar from "@/components/common/UserAvatar.vue";
import LinkPreview from "@/components/tweets/LinkPreview.vue";
import QuoteTweet from "@/components/tweets/QuoteTweet.vue";
import {useTweet} from "@/composables/useTweet";
import {usePost} from "@/composables/usePost";
import type {FeedTokenSheetAsset, Tweet} from "@/types";
import {tagBgColors, tagTextColors} from "@/composables/useTags";
import { useStateStore } from '@/stores/common';
import { useRouter } from 'vue-router';
import { BACKEND_API_URL } from '@/config';
import TradeCurationBadge from '@/components/feed/TradeCurationBadge.vue'
import CommunityTradeCard from '@/components/feed/CommunityTradeCard.vue'
import GameMoment from "./GameMoment.vue"
import GameReward from './GameReward.vue'
import GameActions from './GameActions.vue'
import GameReplies from './GameReplies.vue'
import GameCard from './GameCard.vue'
import { gamePost, findPostGame, type CommunityGame } from '@/apis/communityGames'
import { useChainStore } from '@/stores/chain'
import AccountOriginBadges from '@/components/common/AccountOriginBadges.vue'
import SafeAvatar from '@/components/common/SafeAvatar.vue'
import type { AccountOrigin } from '@/assets/externalSourceLogos'

const router = useRouter();

const video = ref();
let observer: any = null

const props = defineProps({
  tweet: {type: Object as PropType<Tweet>, required: true,},
  gameDetail:Boolean,
  multiline: {type: Boolean, required: false},
  showMarketCap: {type: Boolean, required: false, default: true},
  historicalMetrics: {type: Boolean, default: false},
  hideCommunityHashtag: {type: Boolean, default: false},
  textOnly: {type: Boolean, required: false, default: false}
})
const chain = useChainStore()
const replyVersion=ref(0)
const game = ref<CommunityGame>()
watch([() => chain.activeChainId, () => props.tweet.tweetId, () => props.textOnly], async ([id, postId, textOnly], _, invalidate) => {
  game.value = undefined
  if (id !== 56 || textOnly || !gamePost.test(postId)) return
  let active = true
  invalidate(() => { active = false })
  const detail = await findPostGame(postId)
  if (active && detail && [detail.tick,detail.originTick].includes(props.tweet.tick!)) game.value = detail
}, { immediate: true })
const showXOriginalLink = computed(() => {
  if (gamePost.test(props.tweet.tweetId)) return false
  if (props.tweet.accountType == 0 || props.tweet.externalContentType === 'x_callout') return true

  // Compatibility for X callouts returned by older endpoints which do not yet
  // include externalContentType. Native mirrored callouts use a `co...` id.
  return props.tweet.accountType == 4 && /^\d{15,22}$/.test(String(props.tweet.tweetId || ''))
})
type ExternalSourceKey = 'GMGN' | 'FOMO' | 'PUMP'
const calloutSources = computed<ExternalSourceKey[]>(() => {
  const sources = [props.tweet.externalSource, ...(props.tweet.discoveredSources || '').split(',')]
    .map(source => String(source || '').trim().toUpperCase())
    .filter((source): source is ExternalSourceKey => source === 'GMGN' || source === 'FOMO' || source === 'PUMP')

  return [...new Set(sources)]
})
const accountOriginLinks = computed<Partial<Record<AccountOrigin, string>>>(() => {
  const links: Partial<Record<AccountOrigin, string>> = {}
  const primarySource = String(props.tweet.externalSource || '').toUpperCase() as AccountOrigin
  if (props.tweet.sourceUrl && calloutSources.value.includes(primarySource as ExternalSourceKey)) {
    links[primarySource] = props.tweet.sourceUrl
  }

  const originalTweetId = props.tweet.originalXTweetId || props.tweet.tweetId
  if (showXOriginalLink.value && props.tweet.twitterUsername && originalTweetId) {
    links.X = `https://x.com/${props.tweet.twitterUsername}/status/${originalTweetId}`
  }
  return links
})
const emit = defineEmits<{ openTokenDetails: [asset: FeedTokenSheetAsset] }>()

const {formatEmojiText} = useTweet()
const {
  blogRef,
  profileImg,
  imgurls,
  content,
  isIgnoreAccount,
  steemUrl,
  clickContent,
  clickLinkView,
  clickRetweetView
} = usePost(props.tweet)

const showPageInfo = computed(() => {
  if (props.tweet.pageInfo && props.tweet.pageInfo.length > 10) {
    try {
      const page = JSON.parse(props.tweet.pageInfo)
      if (page && page.url && page.url.startsWith(`https://${window.document.location.host}`)) {
        return false
      }
    } catch (e) {

    }
    return true
  }
})

const onUserAvatar = () => {

}

const gotoTick = (tag: string) => {
  router.push(`/tag-detail/${tag}`)
}

// 获取代理视频URL（通过后端Node.js服务代理绕过CORS）
const getProxiedVideoUrl = (videoUrl: string): string => {
  // 如果URL是Twitter视频，使用后端代理
  if (videoUrl && videoUrl.includes('video.twimg.com')) {
    // 使用后端API代理视频
    return `${BACKEND_API_URL}/tiptag/video-proxy-cached?url=${encodeURIComponent(videoUrl)}`
  }
  return videoUrl
}

// 计算代理后的视频URL
const proxiedVideoUrl = computed(() => {
  if (props.tweet.videoLink) {
    return getProxiedVideoUrl(props.tweet.videoLink)
  }
  return ''
})

onMounted(() => {
  if (props.tweet.videoLink){
    observer = new IntersectionObserver((entries) => {
              entries.forEach((entry) => {
                  if (entry.isIntersecting) {
                      // @ts-ignore
                      entry.target.play();
                  }else {
                      // @ts-ignore
                      entry.target.pause();
                  }
              })
          }, {
              threshold: 0.75
          })

    observer.observe(video.value);
  }
})

onUnmounted(() => {
  observer?.disconnect();
})

</script>

<template>
  <div ref="blogRef">
    <div class="bg-gray-fc rounded-2xl py-4 px-3">
      <div class="flex gap-2 items-stretch">
        <UserAvatar :profile-img="profileImg" :name="tweet.twitterName" :username="tweet.twitterUsername"
                    :followers="tweet.followers" :followings="tweet.followings"
                    :eth-addr="tweet.ethAddr" :twitter-id="tweet.twitterId" :account-type="tweet.accountType"
                    :wallet-type="tweet.walletType" :account-sources="tweet.accountSources"
                    :steem-id="tweet.steemId" :teleported="true" :credit="tweet.credit">
          <template #avatar-img>
            <SafeAvatar :src="profileImg" :wallet-address="tweet.ethAddr" :seed="tweet.twitterId || tweet.twitterUsername || tweet.ethAddr"
              class="h-10 w-10 min-w-10 rounded-full cursor-pointer object-cover bg-color2A"
              @click.stop="onUserAvatar" />
          </template>
        </UserAvatar>
        <div class="min-w-0 flex-1">
          <div class="w-full flex items-center flex-wrap gap-x-2">
            <a class="font-bold text-lg break-words min-w-0"
               @click.stop="onUserAvatar()">{{ tweet.twitterName }}</a>
            <AccountOriginBadges
              :sources="calloutSources"
              :account-type="tweet.accountType"
              :wallet-type="tweet.walletType"
              :eth-addr="tweet.ethAddr"
              :x-collected="tweet.externalContentType === 'x_callout'"
              :source-links="accountOriginLinks"
            />

            <img v-if="tweet.twitterId == '1846600810719072256'" class="w-12 h-12 -ml-2" src="~@/assets/icons/icon-ai.svg" alt="">
          </div>
          <div class="text-sm italic text-grey-64 flex flex-wrap gap-x-4 gap-y-1">
            <span>@{{tweet.twitterUsername}}</span>
            <span>{{ parseTimestamp(tweet.tweetTime) }}</span>
          </div>
          <a v-if="tweet.externalSource && tweet.sourceUrl" :href="tweet.sourceUrl" target="_blank" rel="noopener noreferrer"
             class="mt-1 inline-flex items-center gap-1 text-xs text-grey-64" @click.stop>
            <span>{{ tweet.externalSource.toUpperCase() }} Callout</span>
            <span v-if="tweet.mirrorClaimStatus === 'unclaimed'">· Unclaimed creator</span>
          </a>
        </div>
        <div class="flex shrink-0 flex-col items-end gap-1">
        <GameReward v-if="game?.interactions && tweet.tweetId.startsWith('tgpost-') && !isIgnoreAccount" :post-id="tweet.tweetId" :price="tweet.price"/>
        <el-popover v-else-if="tweet.amount && !tweet.isDeployTweet && showMarketCap" popper-class="c-arrow-popper rounded-sm" position="end"
                    trigger="click" :teleported="true" :persistent="false">
          <template #reference>
            <!-- 两段式：代币数量（紧凑）+ 美元估值，替代难读的 9,432.94($0.7451) 嵌套括号 -->
            <button @click.stop class="h-6 rounded-full px-3 text-white text-sm font-semibold tabular-nums"
                    :class="tweet.isSettled?'bg-grey-light-active':'bg-gradient-primary'">
              {{ formatTokenAmount(tweet.amount) }} ≈ {{ formatUsd((tweet.price ?? 0) * useStateStore().ethPrice * (tweet.amount ?? 0)) }}
            </button>
          </template>
          <template #default>
            <div class="text-grey-normal text-sm px-2">
              <div class="flex justify-between items-center h-7 gap-3">
                <span class="whitespace-nowrap">{{ $t('postView.author') }}</span>
                <span class="font-semibold whitespace-nowrap">{{ formatAmount(tweet.authorAmount) }}({{ formatPrice((tweet.authorAmount ?? 0) * (tweet.price ?? 0) * useStateStore().ethPrice) }})</span>
              </div>
              <div class="flex justify-between items-center h-7 border-t-[0.5px] border-b-[0.5px] border-grey-6f/10 gap-3">
                <span class="whitespace-nowrap">{{$t('postView.curator')}}</span>
                <span class="font-semibold whitespace-nowrap">{{ formatAmount(tweet.curateAmount) }} ({{ formatPrice(((tweet.curateAmount ?? 0)) * (tweet.price ?? 0) * useStateStore().ethPrice) }})</span>
              </div>
              <div v-if="!tweet.listed" class="flex justify-between items-center h-7 gap-3">
                {{ $t('postView.pendingList') }}
              </div>
              <div v-else class="flex justify-between items-center h-7">
                <span class="whitespace-nowrap">{{ $t('postView.endTime') }}:</span>
                <span class="font-semibold whitespace-nowrap">{{ parseTimestamp(new Date((tweet.dayNumber + 3) * 86400000)) }}</span>
              </div>
            </div>
          </template>
        </el-popover>
        <el-popover v-else-if="tweet.isDeployTweet && showMarketCap" popper-class="c-arrow-popper rounded-sm" position="end"
                    trigger="click" :teleported="true" :persistent="false">
          <template #reference>
            <button @click.stop="gotoTick(tweet.tick!)" class="h-6 rounded-full px-3 text-white flex items-center gap-2 text-sm font-semibold"
                    :class="tweet.isSettled?'bg-grey-light-active':'bg-gradient-primary'">
              <img class="w-4 h-4" src="~@/assets/icons/icon-kline-white.svg" alt="">
              {{ formatPrice(useStateStore().ethPrice * (tweet.marketCap ?? 0)) }}
            </button>
          </template>
        </el-popover>
        <TradeCurationBadge v-if="showMarketCap && !textOnly && !tweet.spaceId" :tweet-id="tweet.tweetId" :token="tweet.token" :tick="tweet.tick" :price="tweet.price" />
        </div>

      </div>
      <div class="flex-1 overflow-hidden flex flex-col gap-3 mt-3">
        <div v-if="game?.rootPostId !== tweet.tweetId" class="pl-12">
          <div @click.stop="clickContent"
               class="cursor-pointer text-base tracking-0.2 z-0">
            <a v-if="isIgnoreAccount" :href="steemUrl" class="text-blue-500 break-all z-0" target="_blank">{{''}}</a>
            <div class="whitespace-pre-line break-words content" :class="multiline ? '' : 'multi-content-3'"
                 v-else v-html="formatEmojiText(content, true)"></div>
          </div>
          <!-- Feed token cards already provide the community entry point. -->
          <div class="flex flex-wrap gap-4 mt-1" v-if="tweet.tags && !(hideCommunityHashtag && !textOnly && tweet.tick && tweet.token)">
            <button
                    :style="{backgroundColor: tagBgColors[0], color: tagTextColors[0]}"
                    @click.stop="gotoTick(tweet.tick!)"
                    class="px-2 text-base rounded-md">#{{ tweet.tick }}</button>
          </div>
        </div>
        <div v-if="tweet.videoLink" class="pl-12">
            <video 
              ref="video" 
              controls 
              loop 
              playsinline 
              webkit-playsinline
              :muted="true"
              :src="proxiedVideoUrl || tweet.videoLink"
              class="w-full max-w-full rounded-lg"
            >
              <source :src="proxiedVideoUrl || tweet.videoLink" type="video/mp4">
              您的浏览器不支持视频播放。
            </video>
        </div>
        <div v-if="!textOnly" class="px-3 md:pl-12">
          <GameMoment v-if="game?.momentKind && !isIgnoreAccount" :post-id="tweet.tweetId" :kind="game.momentKind" />
          <GameCard v-if="game && !isIgnoreAccount" class="mb-3" :game="game" />
          <!--       foreign page -->
          <!-- commerce 分享已有代币卡 / 预测卡，隐藏冗余的 tagai.fun 链接预览卡 -->
          <LinkPreview @click.stop="clickLinkView()" class="cursor-pointer"
                       v-if="!game && showPageInfo && !isIgnoreAccount && !tweet.commerceId" :pageInfo="tweet.pageInfo ?? ''" />
          <!--       retweet  -->
          <QuoteTweet class="mt-10px" @click.stop="clickRetweetView()"
                      v-if="tweet.retweetInfo && tweet.retweetInfo.length > 10 && !isIgnoreAccount"
                      :retweetInfo="tweet.retweetInfo"  is-reply/>
          <!--img-1, img-2, img-3, img-4 -->
          <div class="grid md:max-w-[35rem] h-[132px] md:h-auto overflow-hidden border-[1px] border-grey-light-hover rounded-2xl "
               :class="`img-` + (imgurls.length % 5)" v-if="!isIgnoreAccount && imgurls && imgurls.length > 0">
            <el-image v-for="(url, index) of imgurls.slice(0, 4)" :key="url"
                      class="max-h-[300px]"
                      @click.stop
                      :src="imgurls[index]"
                      :zoom-rate="1.2"
                      :max-scale="7"
                      :min-scale="0.2"
                      :preview-src-list="imgurls.slice(0, 4)"
                      :initial-index="index"
                      :hide-on-click-modal="true"
                      :img-attrs="{ referrerpolicy: 'no-referrer' }"
                      fit="cover"/>
          </div>
          <slot name="tweet-trade"></slot>
          <slot name="tweet-mint"></slot>
          <CommunityTradeCard v-if="tweet.tick && tweet.token" :tweet="tweet" :historical="historicalMetrics" @open-details="emit('openTokenDetails', $event)" />
          <GameActions v-if="game?.interactions && game.status==='active' && !isIgnoreAccount" :game="game" :tweet="tweet" @replied="replyVersion++"/>
          <GameReplies v-if="gameDetail && game?.interactions && game.status==='active' && !isIgnoreAccount" :game="game" :post-id="tweet.tweetId" :key="replyVersion"/>
          <slot v-if="!gamePost.test(tweet.tweetId)" name="tweet-action-bar"></slot>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.img-1 {
  grid-template-columns: repeat(1, 1fr);
}

.img-2 {
  grid-template-columns: repeat(2, 1fr);
  gap: 2px;
}

.img-3 {
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 2px;

  :nth-child(2) {
    grid-column: 2 / 2;
    grid-row: 1 / 3;
  }
}

.img-4 {
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
  gap: 2px;
}

@media (max-width: 500px) {
  .img-3 {
    grid-template-columns: repeat(2, 1fr);
    grid-template-rows: repeat(2, 1fr);

    :nth-child(2) {
      grid-column: 2 / 2;
      grid-row: 1 / 3;
    }
  }
}
</style>
