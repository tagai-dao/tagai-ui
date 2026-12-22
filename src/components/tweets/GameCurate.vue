<script setup lang="ts">
import {ref,watch} from 'vue'
import {useGameSocial} from '@/stores/gameSocial'
import {useAccount} from '@/composables/useAccount'
import {useI18n} from 'vue-i18n'
const emit=defineEmits<{curated:[]}>()
const props=defineProps<{gameId:string,postId:string,registered:boolean,compact?:boolean,curated?:boolean,count?:number}>()
const social=useGameSocial(),{updateVPOP}=useAccount(),{t}=useI18n()
const vp=ref(3),open=ref(false),busy=ref(false),done=ref(false),error=ref('')
let epoch=0
watch(()=>[social.scope,props.postId,props.gameId],()=>{epoch++;open.value=false;done.value=false;busy.value=false;error.value=''},{flush:'sync'})
function start(){if(!props.curated&&social.requireUser())open.value=true}
async function submit(){
  if(busy.value||done.value||!social.requireUser()||!props.registered||!Number.isInteger(vp.value)||vp.value<1||vp.value>10)return
  const current=epoch;busy.value=true;error.value=''
  try{
    await social.economy('curate',{gameId:props.gameId,postId:props.postId,vp:vp.value})
    if(current===epoch){emit('curated');done.value=true;open.value=false;void updateVPOP().catch(()=>{})}
  }catch(e){if(current===epoch)error.value=(e as {message?:string})?.message||t('gameHub.error')}
  finally{if(current===epoch)busy.value=false}
}
</script>
<template>
  <button type="button" class="flex items-center gap-1 p-2 -m-2 text-sm font-bold"
    :class="done||curated?'text-red-e6':'text-grey-bd'"
    :aria-label="$t(done||curated?'gameEconomy.curated':'gameEconomy.curate')"
    :title="$t(done||curated?'gameEconomy.curated':'gameEconomy.curate')"
    :disabled="busy||done||curated" @click.stop="start">
    <i class="w-6 h-6" :class="done||curated?'btn-icon-curate-active':'btn-icon-curate'"/>
    {{ compact ? count??0 : $t(done||curated?'gameEconomy.curated':'gameEconomy.curate') }}
  </button>
  <el-dialog v-model="open" modal-class="overlay-white" class="max-w-[500px] rounded-[20px]"
    append-to-body width="90%" align-center destroy-on-close :close-on-click-modal="!busy"
    :close-on-press-escape="!busy" :show-close="!busy" :title="$t('curation.curate')">
    <div class="grid gap-4 px-4 pb-4" @click.stop>
      <template v-if="!registered">
        <p>{{ $t('gameEconomy.steem') }}</p>
        <RouterLink to="/bsc/profile">{{ $t('profileView.profile') }} →</RouterLink>
      </template>
      <template v-else>
        <el-slider v-model="vp" :min="1" :max="10" :step="1" :disabled="busy" aria-label="VP"/>
        <label>VP <input v-model.number="vp" type="number" min="1" max="10" step="1" :disabled="busy" class="w-16 border rounded p-1"/></label>
        <span>{{ $t('gameEconomy.cost',{vp}) }}</span>
        <button type="button" class="bg-gradient-primary text-white font-semibold rounded-full h-11 disabled:opacity-50"
          :disabled="busy||vp<1||vp>10||!Number.isInteger(vp)" @click="submit">{{ $t('gameEconomy.confirmCurate') }}</button>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
    </div>
  </el-dialog>
</template>
