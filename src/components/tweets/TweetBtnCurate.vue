<script setup lang="ts">
import { steemLinkReady } from '@/composables/steemLinkReady'
import {computed, ref, onUnmounted, watch} from "vue";
import {handleErrorTip} from "@/utils/notify";
import {useModalStore, useStateStore} from "@/stores/common";
import { GlobalModalType, type Tweet } from "@/types";
import { OperateType, useTweet } from "@/composables/useTweet";
import errCode from "@/errCode";
import { useAccount } from "@/composables/useAccount";
import { useChainStore } from "@/stores/chain";
import { useAccountStore } from "@/stores/web3";
import { useCommunityStore } from "@/stores/community";
import { create } from "@/utils/ipshare";

const props = defineProps<{
    tweet: Tweet;
    hideNumber?: boolean;
    btnclass?: string;
    numberclass?: string;
  }>()
const emits = defineEmits(['newLike'])
const stateStore = useStateStore()
const isCreatingIPShare = ref(false);
const isCurating = ref(false);
const curateVisible = ref(false);

const { preCheckCuration, userCurate } = useTweet()
const { op, vp } = useAccount();
const curateAmount = ref(3);

async function createIPShare() {
  try {
    isCreatingIPShare.value = true
    await create(useAccountStore().getAccountInfo.ethAddr!);
    useAccountStore().ipshare = {
      ethAddr: useAccountStore().getAccountInfo.ethAddr!,
      shareSupply: 10,
      created: true
    };
  } catch (error) {
    handleErrorTip(error)
  } finally {
    isCreatingIPShare.value = false
  }
}

const accounts = useAccountStore()
const chains = useChainStore()
const modal = useModalStore()
let mounted = true
onUnmounted(() => { mounted = false })
watch([() => accounts.sessionVersion, () => accounts.getAccountInfo?.twitterId,
  () => chains.activeChainId, () => props.tweet.tweetId], () => { curateVisible.value = false })

async function preCurate() {
  if (isCurating.value) return
  isCurating.value = true
  const current = accounts.getAccountInfo
  const version = accounts.sessionVersion
  const chain = chains.activeChainId
  const id = props.tweet.tweetId
  const valid = () => mounted && accounts.isSessionCurrent(version) && chain === chains.activeChainId &&
    current?.twitterId === accounts.getAccountInfo?.twitterId && id === props.tweet.tweetId
  try {
    if (!(await preCheckCuration(OperateType.CURATE, props.tweet, 0, steemLinkReady.value)) || !valid()) return
    const key = 'steem-prompt-' + current.twitterId
    let skipped = false
    try { skipped = sessionStorage.getItem(key) === '1' } catch {}
    if (steemLinkReady.value && !current.steemId && !skipped) {
      let resumed = false
      modal.setModalVisible(true, GlobalModalType.Register, { resume() {
        if (resumed || !valid()) return
        resumed = true
        try { sessionStorage.setItem(key, '1') } catch {}
        curateVisible.value = true
      } })
      return
    }
    curateVisible.value = true
  } catch (error) {
    handleErrorTip(error)
  } finally { isCurating.value = false }
}

async function confirmCurate() {
  try{
    if (isCurating.value) return
    isCurating.value = true
    if (!(await preCheckCuration(OperateType.CURATE, props.tweet, curateAmount.value, steemLinkReady.value)) || !curateVisible.value) {
      return;
    }
    await userCurate(props.tweet, props.tweet.tick!, curateAmount.value)
    if (!props.tweet.liked){
      props.tweet.likeCount = (props.tweet.likeCount ?? 0) + 1;
      props.tweet.liked = 1;
    }
    props.tweet.curateCount = (props.tweet.curateCount ?? 0) + 1;
    props.tweet.curated = 1;
    curateVisible.value = false
  } catch (e) {
    if (e === errCode.TWITTER_ERR) {
      e = errCode.LIKE_FREQUENT
    }
    if (e === errCode.USER_ALREADY_CURATED_TWEET) {
      props.tweet.curated = 1;
      if (!props.tweet.liked){
        props.tweet.likeCount = (props.tweet.likeCount ?? 0) + 1;
        props.tweet.liked = 1;
      }
      return;
    }
    console.log(e)
    handleErrorTip(e)
  } finally {
    isCurating.value = false
  }
}

</script>

<template>
  <button class="flex justify-center items-center gap-2 p-2 -m-2" :aria-label="$t('curation.curate')" :title="$t('curation.curate')"
          :class="btnclass"
          :disabled="isCurating"
          @click.stop="preCurate">
    <i-ep-loading v-if="isCurating" class="animate-spin w-6 h-6"/>
    <i v-else class="w-6 h-6 min-w-6"
       :class="tweet.curated ? 'btn-icon-curate-active' : 'btn-icon-curate'"></i>
    <span class="text-sm font-bold"
      v-if="!hideNumber"
      :class="numberclass + ' ' + (tweet.curated ? 'text-red-e6' : 'text-grey-bd')">
    {{ tweet.likeCount ?? 0 }}</span>
    <slot name="number"></slot>
  </button>
  <el-dialog v-model="curateVisible"
           modal-class="overlay-white"
           class="max-w-[500px] rounded-[20px]"
             append-to-body
           width="90%" :show-close="false" align-center destroy-on-close>
      <div class="flex flex-col items-center p-4">
        <h2 class="text-2xl font-bold mb-4">{{ $t('curation.curate') }}</h2>
        <p v-if="$i18n.locale==='en'" class="text-sm text-gray-500 mb-4">
          User can Curate to tweets if you have registered social account on the platform.
          <br />
          The curation reward will be depended on the curate amount. The more you curate, the more reward the author and you will get.
          <br />
          Curate will cost you 1-10 VP(voting power) that you selected, and every user has initial 200 vp which will recover 100% per 3days.
        </p>
        <p v-if="$i18n.locale==='zh'" class="text-sm text-gray-500 mb-4">
          如果您已在平台上注册社交账户，则用户可以对推文进行策展。<br/>
          策展奖励将取决于策展量。策展越多，您和作者获得的奖励就越多。 <br/>
          策展将花费您选择的 1-10 VP（投票权），每个用户都有初始 200 vp，每 3 天将恢复 100%。
        </p>
        <el-slider v-model="curateAmount" :min="1" :max="10" :step="1" class="w-full mb-4 slider" />
        <div class="text-sm w-full text-gray-500 mb-4">{{ $t('consume') }}
          <span class="text-red-500"> VP: {{ curateAmount }}</span>
        </div><div class="text-sm w-full text-gray-500 mb-4">{{ $t('remain') }}
          <span class="text-green-500"> VP: {{ Math.floor(vp) }}</span>
        </div>
        <div class="flex flex-col gap-4 w-full" v-if="!useAccountStore().ipshare.ethAddr">
          <!-- <p>
            {{ $t('ipshare.createIPShareTip') }}
          </p>

          <button class="w-full bg-gradient-primary text-white flex justify-center items-center text-h5 rounded-full h-11" :disabled="isCreatingIPShare" @click="createIPShare">
            {{$t('ipshare.createIpShare')}}
            <i-ep-loading v-if="isCreatingIPShare" class="animate-spin w-6 h-6"/>
          </button> -->

          <button class="w-full bg-gradient-primary text-white flex justify-center items-center text-h5 rounded-full h-11" :disabled="isCurating" @click="confirmCurate">
            {{ $t('ipshare.curateDerictly') }}  
            <i-ep-loading v-if="isCurating" class="animate-spin w-6 h-6"/>
          </button>

        </div>
        <button v-else class="w-full bg-gradient-primary text-white flex justify-center items-center text-h5 rounded-full h-11" :disabled="isCurating" @click="confirmCurate">
          {{$t('confirm')}}
          <i-ep-loading v-if="isCurating" class="animate-spin w-6 h-6"/>
        </button>
      </div>
</el-dialog>
</template>

<style scoped>
.slider ::v-deep(.el-slider__bar) {
  background-color: #FF7A00;
}
.slider ::v-deep(.el-slider__button) {
  border: 2px solid #FF7A00;
}
</style>
