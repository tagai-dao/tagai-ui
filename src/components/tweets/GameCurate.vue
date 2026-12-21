<script setup lang="ts">
import {ref,watch} from 'vue'
import {useGameSocial} from '@/stores/gameSocial'
import {useAccount} from '@/composables/useAccount'
import {useI18n} from 'vue-i18n'
const props=defineProps<{gameId:string,postId:string,registered:boolean}>()
const social=useGameSocial(),{updateVPOP}=useAccount(),{t}=useI18n()
const vp=ref(3),open=ref(false),busy=ref(false),done=ref(false),error=ref('')
let epoch=0
watch(()=>[social.scope,props.postId,props.gameId],()=>{epoch++;open.value=false;done.value=false;busy.value=false;error.value=''},{flush:'sync'})
function start(){if(social.requireUser())open.value=true}
async function submit(){
  if(busy.value||done.value||!social.requireUser()||!props.registered||!Number.isInteger(vp.value)||vp.value<1||vp.value>10)return
  const current=epoch;busy.value=true;error.value=''
  try{
    await social.economy('curate',{gameId:props.gameId,postId:props.postId,vp:vp.value})
    if(current===epoch){done.value=true;open.value=false;void updateVPOP().catch(()=>{})}
  }catch(e){if(current===epoch)error.value=(e as {message?:string})?.message||t('gameHub.error')}
  finally{if(current===epoch)busy.value=false}
}
</script>
<template>
  <div class="grid gap-2 text-sm">
    <button v-if="!open" type="button" class="text-left underline" :disabled="done" @click="start">{{ $t(done?'gameEconomy.curated':'gameEconomy.curate') }}</button>
    <div v-else-if="!registered" class="flex gap-2 items-center"><span>{{ $t('gameEconomy.steem') }}</span><RouterLink to="/bsc/profile">{{ $t('profileView.profile')||'Profile' }} →</RouterLink><button type="button" @click="open=false">×</button></div>
    <div v-else class="flex flex-wrap items-center gap-2">
      <label>VP <input v-model.number="vp" type="number" min="1" max="10" step="1" :disabled="busy" class="w-16 border rounded p-1"/></label>
      <span>{{ $t('gameEconomy.cost',{vp}) }}</span>
      <button type="button" :disabled="busy||vp<1||vp>10||!Number.isInteger(vp)" @click="submit">{{ $t('gameEconomy.confirmCurate') }}</button>
      <button type="button" :disabled="busy" @click="open=false">{{ $t('gameHub.cancel') }}</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
