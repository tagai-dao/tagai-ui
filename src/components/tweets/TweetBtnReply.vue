<script setup lang="ts">
import {parseTimestamp} from "@/utils/helper";
import {handleErrorTip} from "@/utils/notify";
import {useGameSocial} from '@/stores/gameSocial'
import {OP_CONSUME} from '@/config'
import {useAccount} from '@/composables/useAccount'
import {ref,watch,unref} from "vue";
import { OperateType, useTweet } from "@/composables/useTweet";
import {usePost} from "@/composables/usePost";
import TweetInput from "@/components/tweets/TweetInput.vue";
import { type Tweet } from "@/types";
import { openTwitterIntent, isNativeTwitterAccount } from "@/utils/twitterPost";
import { useAccountStore } from "@/stores/web3";

const props = defineProps<{
    tweet: Tweet;
    gameId?:string;
    hideNumber?: boolean;
  }>()
const { content, imgurls, profileImg } = usePost(props.tweet);

const social=useGameSocial()
const {updateVPOP}=useAccount()
const syncX=ref(false)
const unbound=ref(false)
const emit=defineEmits<{gameReplied:[]}>()
let attempt:{body:string,id:string}|undefined
watch([()=>social.scope,()=>props.gameId,()=>props.tweet.tweetId],()=>{
  attempt=undefined
  syncX.value=unbound.value=false
  replyVisible.value=false
})
const tweetInput = ref()
const isRepling = ref(false)
const replyVisible = ref(false)
const {formatEmojiText, preCheckCuration, userReply} = useTweet()
const accStore = useAccountStore()

const preReply = async () => {
  try{
    if(props.gameId&&!social.requireUser())return
    syncX.value=unbound.value=false
    replyVisible.value = true
  } catch (e) {
    handleErrorTip(e)
  } finally {
    isRepling.value = false
  }
};

async function reply() {
  if(isRepling.value)return
  const text = tweetInput.value.formatElToTextContent(tweetInput.value.contentRef)

  if (unref(tweetInput.value.leftWordsLength) < 0 || unref(tweetInput.value.tweetLength) == 0) {
    return;
  }

  try{
    isRepling.value = true
    if(props.gameId){
      if(!social.requireUser()||!text.trim())return
      const parentId=props.tweet.tweetId
      const root=parentId.startsWith('tgroot')
      if(!attempt||attempt.body!==text)attempt={body:text,id:crypto.randomUUID()}
      const current=attempt
      const requested=syncX.value
      const result=await social.request<{xBound?:boolean}>(root?'comment':'reply',{gameId:props.gameId,parentId:root?undefined:parentId,body:text,requestId:current.id,requireXBinding:requested})
      if(current===attempt){
        if(requested&&!result.xBound){
          unbound.value=true
          syncX.value=false
          return
        }
        if(requested)window.open('https://x.com/intent/post?'+new URLSearchParams({text,url:'https://tagai.fun/bsc/post-detail/'+parentId}),'_blank','noopener,noreferrer')
        void updateVPOP().catch(()=>{})
        attempt=undefined
        replyVisible.value=false
        emit('gameReplied')
      }
      return
    }
    if (!(await preCheckCuration(OperateType.REPLY, props.tweet))) {
      return
    }
    if (isNativeTwitterAccount(accStore.getAccountInfo?.accountType)) {
      openTwitterIntent({
        text,
        tick: props.tweet.tick,
        replyToTweetId: props.tweet.tweetId,
      })
    } else {
      await userReply(props.tweet, text, props.tweet.tick!)
    }
    replyVisible.value = false
  } catch (e) {
    handleErrorTip(e)
  } finally {
    isRepling.value = false
  }
}

</script>

<template>
  <button class="flex justify-center items-center gap-2 p-2 -m-2" :aria-label="$t('postView.reply')" :title="$t('postView.reply')"
          @click.stop="preReply"
          :disabled="isRepling">
    <i-ep-loading v-if="isRepling" class="animate-spin w-5 h-5"/>
    <i v-else class="w-6 h-6 min-w-6" :class="tweet.replied ? 'btn-icon-reply-active' : 'btn-icon-reply'"></i>
    <span class="text-sm font-bold"
          v-if="!hideNumber"
          :class="tweet.replied ? 'text-blue-32' : 'text-grey-bd'">
        {{ tweet.replyCount ?? 0 }}</span>
  </button>

  <!--    reply-->
  <el-dialog v-model="replyVisible"
             modal-class="overlay-white"
             class="max-w-[500px] rounded-[20px]" append-to-body
             width="90%" :show-close="false" align-center destroy-on-close>
    <div class="flex-1 overflow-y-auto py-5 max-h-[80vh]">
      <div class="flex justify-start items-stretch gap-2">
        <img v-if="profileImg" class="w-8 h-8 min-w-8 min-h-8 rounded-full"
             :src="profileImg" alt=""/>
        <img v-else class="w-8 h-8 min-w-8 min-h-8 rounded-full"
             src="~@/assets/icons/icon-default-avatar-v2.png" alt="">
        <div class="flex-1">
          <div class="flex-1">
            <div class="text-base font-semibold leading-4">
              {{ tweet.twitterName??'Username' }}
            </div>
            <div class="flex items-center gap-1 text-grey-light-active leading-3">
                <span class="text-sm">
                  @{{ tweet.twitterUsername??'username' }}
                </span>
              <span class=""> · </span>
              <span class="whitespace-nowrap">
                  {{ parseTimestamp(tweet.tweetTime)??'**' }}
                </span>
            </div>
          </div>
          <div class="text-left font-normal mt-2">
            <div class="text-sm leading-5 whitespace-pre-line break-word multi-content"
                 v-html="formatEmojiText(content, true)"></div>
            <div v-if="imgurls" class="">
              <span v-for="(url, index) of imgurls.slice(0, 4)" :key="index" :title="url">[Pic]</span>
            </div>
          </div>
        </div>
      </div>
      <div class="mt-3">
        <TweetInput ref="tweetInput" :max-length="280" :tick="tweet.tick">
          <template #placeholder>
            {{$t('postView.writeCommentTip')}}
          </template>
        </TweetInput>
      </div>
      <label v-if="gameId" class="flex gap-2 items-center mt-2 text-sm">
        <input type="checkbox" v-model="syncX" :disabled="isRepling"/>{{ $t('gameHub.sync') }}
      </label>
      <p v-if="gameId&&unbound" role="status">{{ $t('gameHub.xUnbound') }}</p>
      <div class="flex justify-end mt-3">
        <button class="h-10 px-5 bg-gradient-primary text-white font-bold rounded-full text-lg
                         flex items-center justify-center gap-2 disabled:opacity-30"
                :disabled="isRepling"
                @click="reply">
          <span class="text-white text-h5">{{$t('postView.reply')}}<template v-if="gameId"> · {{ tweet.tweetId.startsWith('tgroot')?OP_CONSUME.POST:OP_CONSUME.REPLY }} OP</template></span>
          <i-ep-loading v-if="isRepling" class="w-4 h-4"/>
        </button>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>

</style>
