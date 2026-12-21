<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useGameSocial} from '@/stores/gameSocial'
import SafeAvatar from '@/components/common/SafeAvatar.vue'
import AuthoredGames from './AuthoredGames.vue'
const props=defineProps<{accountId?:string,handle?:string,embedded?:boolean,showGames?:boolean}>()
const social=useGameSocial()
type Person={accountId:string,name:string,handle:string,avatar:string}
type Profile=Person&{followers:number,followings:number,following:boolean,friends:boolean,self:boolean}
const profile=ref<Profile>(),busy=ref(false),failed=ref(false),invite=ref(''),code=ref(''),rows=ref<Person[]>([]),next=ref<string>(), tab=ref<'following'|'followers'|'friends'>('following')
const ready=computed(()=>!!profile.value)
let epoch=0
async function load(){
  const run=++epoch;profile.value=undefined;rows.value=[];next.value=undefined;invite.value=code.value='';busy.value=true;failed.value=false
  try{const data=await social.relationship<{profile:Profile}>('profile',props.accountId?{subjectId:props.accountId}:props.handle?{subjectHandle:props.handle}:{})
    if(run!==epoch)return;profile.value=data.profile
    if(data.profile.self)await list(true,run)
  }catch{if(run===epoch)failed.value=true}
  finally{if(run===epoch)busy.value=false}
}
async function list(reset=false,run=epoch){
  if(reset){rows.value=[];next.value=undefined}
  const kind=tab.value
  try{const result=await social.relationship<{rows:Person[],next:string|null}>(kind,{before:next.value})
    if(run===epoch&&kind===tab.value){rows.value.push(...result.rows.filter(p=>!rows.value.some(x=>x.accountId===p.accountId)));next.value=result.next||undefined}
  }catch{if(run===epoch)failed.value=true}
}
async function choose(kind:typeof tab.value){
  if(busy.value)return;tab.value=kind;busy.value=true;failed.value=false
  const run=epoch;await list(true,run);if(run===epoch)busy.value=false
}
async function more(){
  if(busy.value||!next.value)return;busy.value=true
  const run=epoch;await list(false,run);if(run===epoch)busy.value=false
}
async function act(kind:string,id?:string,on?:boolean){
  if(busy.value||!profile.value||!social.requireUser())return
  const run=epoch;busy.value=true;failed.value=false
  try{const data=await social.relationship<{code?:string,on?:boolean}>(kind,{id,on})
    if(run!==epoch)return
    if(kind==='invite'){invite.value=data.code||'';return}
    if(kind==='revoke'){invite.value='';return}
    if(kind==='accept')code.value=''
    const data2=await social.relationship<{profile:Profile}>('profile',{subjectId:profile.value.accountId})
    if(run!==epoch)return;profile.value=data2.profile
    if(profile.value.self)await list(true,run)
  }catch{if(run===epoch)failed.value=true}
  finally{if(run===epoch)busy.value=false}
}
watch(()=>[props.accountId,props.handle,social.scope],load,{immediate:true})
defineExpose({ready,profile})
</script>
<template>
  <section v-if="ready||!embedded" class="rounded-2xl border border-grey-6f/20 p-4 grid gap-3">
    <p v-if="!ready&&busy" role="status">{{ $t('loading') }}</p>
    <button v-else-if="!ready&&failed" @click="load">{{ $t('socialGraph.unavailable') }} · {{ $t('gameHub.failed') }}</button>
    <template v-if="profile">
      <div class="flex items-center gap-3">
        <SafeAvatar v-if="!embedded" class="w-12 h-12 rounded-full" :src="profile.avatar" :seed="profile.accountId"/>
        <div><h2 class="font-semibold">{{ embedded?$t('socialGraph.title'):profile.name }}</h2><span v-if="!embedded&&profile.handle">@{{ profile.handle }}</span></div>
        <button v-if="!profile.self" class="ml-auto rounded-full border px-4 py-2" :disabled="busy" @click="act('follow',profile.accountId,!profile.following)">{{ $t(profile.following?'socialGraph.unfollow':'socialGraph.follow') }}</button>
        <span v-if="profile.friends">{{ $t('socialGraph.friends') }}</span>
      </div>
      <p>{{ profile.followers }} {{ $t('socialGraph.followers') }} · {{ profile.followings }} {{ $t('socialGraph.following') }}</p>
      <RouterLink v-if="embedded" :to="'/bsc/social-user/'+profile.accountId">{{ $t('socialGraph.profile') }} →</RouterLink>
      <a v-else :href="'https://play.tagclaw.com/creators/u-'+profile.accountId" target="_blank" rel="noopener noreferrer">TagClaw Play ↗</a>
      <template v-if="profile.self&&!embedded">
        <div class="flex flex-wrap gap-3"><button v-for="kind in (['following','followers','friends'] as const)" :key="kind" :disabled="busy" :aria-pressed="tab===kind" @click="choose(kind)">{{ $t('socialGraph.'+kind) }}</button></div>
        <template v-if="tab==='friends'">
          <div class="flex flex-wrap gap-2"><button :disabled="busy" @click="act('invite')">{{ $t('socialGraph.invite') }}</button><button :disabled="busy" @click="act('revoke')">{{ $t('socialGraph.revoke') }}</button></div>
          <input v-if="invite" readonly :value="invite" :aria-label="$t('socialGraph.invite')"/>
          <p v-if="invite" class="text-xs">{{ $t('socialGraph.inviteHint') }}</p>
          <form class="flex gap-2" @submit.prevent="act('accept',code.trim())"><input v-model="code" maxlength="32" required pattern="[a-f0-9]{32}" :placeholder="$t('socialGraph.code')" :disabled="busy"/><button :disabled="busy">{{ $t('socialGraph.accept') }}</button></form>
        </template>
        <div v-for="person in rows" :key="person.accountId" class="flex items-center gap-3">
          <RouterLink :to="'/bsc/social-user/'+person.accountId">{{ person.name }}</RouterLink>
          <button v-if="tab==='friends'" :disabled="busy" @click="act('remove',person.accountId)">{{ $t('socialGraph.remove') }}</button>
        </div>
        <button v-if="next" :disabled="busy" @click="more">{{ $t('loadMore') }}</button>
      </template>
      <p v-if="failed" role="alert">{{ $t('socialGraph.unavailable') }}</p>
      <template v-if="showGames&&!embedded"><h3>{{ $t('gameHub.games') }}</h3><AuthoredGames :account-id="profile.accountId"/></template>
    </template>
  </section>
</template>
