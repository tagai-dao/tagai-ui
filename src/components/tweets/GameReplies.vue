<script setup lang="ts">
import {ref,watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {gamePath,type CommunityGame} from '@/apis/communityGames'
import {useGameSocial} from '@/stores/gameSocial'
type Reply={seq:string,alias:string,body:string,created:number,canDelete:boolean}
const props=defineProps<{game:CommunityGame,postId:string}>()
const social=useGameSocial(),{t}=useI18n()
const rows=ref<Reply[]>([]), next=ref<string>(), busy=ref(false), failed=ref(false)
let revision=0
async function load(remove?:Reply) {
  if(remove&&!window.confirm(t('gameHub.confirm')))return
  const current=++revision
  busy.value=true
  failed.value=false
  const gameId=props.game.gameId,parentId=props.postId
  try {
    if(remove){
      await social.request('remove',{gameId,seq:remove.seq})
      if(current!==revision)return
      social.refresh(parentId)
      rows.value=rows.value.filter(r=>r.seq!==remove.seq)
      return
    }
    const page=await social.request<{rows:Reply[],next?:string}>('replies',{gameId,parentId,before:next.value})
    if(current===revision){rows.value=[...page.rows,...rows.value];next.value=page.next||undefined}
  }catch{if(current===revision)failed.value=true}
  finally{if(current===revision)busy.value=false}
}
watch(()=>[social.scope,props.postId,props.game.gameId],()=>{
  revision++
  rows.value=[]
  next.value=undefined
  if(props.postId!==props.game.rootPostId)void load()
},{immediate:true})
</script>
<template>
  <section class="space-y-3 py-3" @click.stop>
    <RouterLink v-if="postId===game.rootPostId" :to="gamePath(game)+'#discussion'">{{ $t('gameHub.discussion') }} →</RouterLink>
    <template v-else>
      <h3>{{ $t('postView.comments') }}</h3>
      <button v-if="failed||next" :disabled="busy" @click="load()">{{ $t(failed?'gameHub.failed':'gameHub.earlier') }}</button>
      <article v-for="row of rows" :key="row.seq" class="border-t pt-3">
        <strong>{{row.alias}}</strong> · <time class="text-sm text-grey-64">{{ new Date(row.created*1000).toLocaleString() }}</time>
        <button v-if="row.canDelete" class="float-right text-sm" :disabled="busy" @click="load(row)">{{ $t('gameHub.remove') }}</button>
        <p class="whitespace-pre-wrap break-words">{{row.body}}</p>
      </article>
    </template>
  </section>
</template>
