<script setup lang="ts">
import {ref,watch} from 'vue'
import {useGameSocial} from '@/stores/gameSocial'
import {useAccountStore} from '@/stores/web3'
import {getNewMessageCount} from '@/apis/api'
import TabSocial from './TabSocial.vue'
const social=useGameSocial()
type Notice={accountId:string,name:string,kind:string,subject:string,created:number,unread:boolean}
const rows=ref<Notice[]>([]), status=ref<'loading'|'ready'|'legacy'|'error'>('loading'), asOf=ref(0),busy=ref(false)
let epoch=0
async function load(){
  const run=++epoch;rows.value=[];status.value='loading'
  if(!social.actor){status.value='legacy';return}
  // A disabled/old backend retains the native inbox. A failed enabled
  // request is shown as unavailable instead of advancing the read marker.
  try{await social.relationship('profile')}catch(error){if(run===epoch)status.value=(error as {status?:number})?.status===404?'legacy':'error';return}
  try{const result=await social.relationship<{rows:Notice[],asOf:number}>('notifications')
    if(run===epoch){rows.value=result.rows;asOf.value=result.asOf;status.value='ready'}
  }catch{if(run===epoch)status.value='error'}
}
async function mark(){
  const run=epoch;busy.value=true
  try{
    await social.relationship('readNotifications',{asOf:asOf.value})
    if(run===epoch){
      const account=useAccountStore()
      const actor=social.actor,scope=social.scope
      const count=await getNewMessageCount(actor, account.getAccountInfo?.lastReadMessageTime).catch(()=>null)
      if(run===epoch&&scope===social.scope&&typeof count==='number')account.unreadMessageCount=count
      if(run===epoch)await load()
    }
  }
  catch{if(run===epoch)status.value='error'}
  finally{busy.value=false}
}
watch(()=>social.scope,load,{immediate:true})
</script>
<template>
  <TabSocial v-if="status==='legacy'"/>
  <div v-else class="grid gap-3">
    <button v-if="status==='ready'" :disabled="busy" @click="mark">{{ $t('socialGraph.markRead') }}</button>
    <p v-if="status==='loading'" role="status">{{ $t('loading') }}</p>
    <button v-if="status==='error'" @click="load">{{ $t('gameHub.failed') }}</button>
    <p v-if="status==='ready'&&!rows.length">{{ $t('notificationView.noMsg') }}</p>
    <article v-for="(row,i) in rows" :key="i" class="rounded-xl p-3 bg-surface">
      <span v-if="row.unread">● </span><RouterLink :to="'/bsc/social-user/'+row.accountId">{{ row.name }}</RouterLink>
      <span> {{ $t('socialGraph.notice.'+row.kind) }}</span>
      <RouterLink v-if="row.subject" :to="'/bsc/post-detail/'+row.subject"> →</RouterLink>
      <small class="block">{{ new Date(row.created*1000).toLocaleString() }}</small>
    </article>
  </div>
</template>
