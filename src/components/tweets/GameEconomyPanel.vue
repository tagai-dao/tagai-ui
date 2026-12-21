<script setup lang="ts">
import {ref,watch} from 'vue'
import type {CommunityGame} from '@/apis/communityGames'
import {useGameSocial} from '@/stores/gameSocial'
import {useModalStore} from '@/stores/common'
import {GlobalModalType} from '@/types'
import {useI18n} from 'vue-i18n'
import GameCurate from './GameCurate.vue'
export type GameEconomyState={gameId:string,tick:string,originTick:string,independentTick?:string,owner:boolean,consent:boolean,eligible:boolean,active:boolean,targetTick:string|null,token:string|null,pool:string|null,upgradeAvailable:boolean,steemRegistered:boolean,canGrant?:boolean,granted?:boolean,ownAipro?:boolean,needsCreatorGrant?:boolean}
const props=defineProps<{game:CommunityGame}>()
const emit=defineEmits<{state:[GameEconomyState|undefined],upgraded:[]}>()
const social=useGameSocial(),modal=useModalStore(),{t}=useI18n()
const state=ref<GameEconomyState & {walletGrantAvailable?:boolean}>(),pending=ref(false),error=ref('')
const requestedUntil=ref('')
let epoch=0
async function load(){
  const current=++epoch;state.value=undefined;emit('state',undefined);pending.value=true;error.value=''
  try{const result=await social.economy<{state:GameEconomyState}>('status',{gameId:props.game.gameId})
    if(current===epoch){state.value=result.state;emit('state',state.value)}
  }catch(e){if(current===epoch)error.value=(e as {message?:string})?.message||t('gameHub.error')}
  finally{if(current===epoch)pending.value=false}
}
async function change(kind:'consent'|'upgrade'|'grant'|'requestWalletGrant',on?:boolean){
  const s=state.value
  if(pending.value||!s||!(kind==='grant'?s.canGrant:s.owner)||!social.requireUser())return
  if(kind==='upgrade'&&!window.confirm(t('gameEconomy.upgradeConfirm',{tick:s.targetTick,token:s.token})))return
  if(kind==='consent'&&on&&!window.confirm(t('gameEconomy.enableConfirm',{tick:s.targetTick,token:s.token,pool:s.pool})))return
  if(kind==='grant'&&on&&!window.confirm(t(s.ownAipro?'gameWaiver.confirm':'gameGrant.confirm',{title:props.game.title,tick:s.targetTick,token:s.token,pool:s.pool})))return
  if(kind==='grant'&&!on&&!window.confirm(t('gameWaiver.revoke',{title:props.game.title})))return
  if(kind==='requestWalletGrant'&&(!s.walletGrantAvailable||!window.confirm(t('walletWaiver.confirm',{title:props.game.title,token:s.token,pool:s.pool}))))return
  const current=epoch;pending.value=true;error.value=''
  try{
    const result=await social.economy<{state:GameEconomyState,expires?:number}>(kind,{gameId:props.game.gameId,on,tick:s.targetTick,token:s.token,pool:s.pool})
    if(current===epoch&&kind==='requestWalletGrant'&&result.expires)requestedUntil.value=new Date(result.expires*1000).toLocaleString()
    if(current===epoch){state.value=result.state;emit('state',state.value);if(kind==='upgrade')emit('upgraded')}
  }catch(e){if(current===epoch)error.value=(e as {message?:string})?.message||t('gameHub.error')}
  finally{if(current===epoch)pending.value=false}
}
watch(()=>[props.game.gameId,social.scope],()=>{requestedUntil.value='';load()},{immediate:true})
</script>
<template>
  <section class="rounded-2xl border border-grey-6f/20 p-4 grid gap-3" aria-label="Game economy">
    <h2 class="font-bold">{{ $t('gameEconomy.title') }}</h2>
    <p v-if="pending&&!state" role="status">{{ $t('loading') }}</p>
    <template v-if="state">
      <p role="status">{{ $t(state.active?'gameEconomy.active':'gameEconomy.inactive') }} · #{{ state.tick }}</p>
      <p v-if="state.targetTick" class="text-xs break-all">#{{ state.targetTick }} · {{ state.token }}<br/>{{ $t('gameEconomy.pool') }}: {{ state.pool }}</p>
      <p v-if="state.ownAipro" class="text-sm" aria-live="polite">
        {{ $t(state.needsCreatorGrant?'gameWaiver.waiting':state.active?'gameWaiver.active':'gameWaiver.ready') }}
        <button v-if="!state.active" class="underline" type="button" :disabled="pending" @click="load">{{ $t('gameWaiver.refresh') }}</button>
      </p>
      <p v-if="state.independentTick" class="text-xs">{{ $t('gameEconomy.independent') }} #{{ state.independentTick }}</p>
      <p class="text-xs">{{ $t('gameEconomy.explanation') }}</p>
      <GameCurate v-if="state.active&&!state.owner&&state.tick===state.originTick" :game-id="game.gameId" :post-id="game.rootPostId" :registered="state.steemRegistered"/>
      <div v-if="state.owner" class="grid gap-2">
        <template v-if="state.walletGrantAvailable && state.needsCreatorGrant">
          <button type="button" class="rounded-lg border border-grey-6f/30 px-3 py-2 font-semibold" :disabled="pending" @click="change('requestWalletGrant')">
            {{ $t(requestedUntil?'walletWaiver.renew':'walletWaiver.request') }}
          </button>
          <p class="text-xs" role="status">{{ requestedUntil?$t('walletWaiver.sent',{until:requestedUntil}):$t('walletWaiver.hint') }}</p>
        </template>
        <a :href="'https://play.tagclaw.com/game-economy?game='+game.gameId" target="_blank" rel="noopener noreferrer">{{ $t('gameEconomy.verify') }} ↗</a>
        <button type="button" :disabled="pending" @click="modal.setModalVisible(true,GlobalModalType.CreateCoin)">{{ $t('gameEconomy.issue') }}</button>
        <p class="text-xs">{{ $t('gameEconomy.issueHint') }}</p>
        <button v-if="state.consent||(state.eligible&&state.targetTick===state.tick)" type="button" :disabled="pending" @click="change('consent',!state.consent)">{{ $t(state.consent?'gameEconomy.disable':'gameEconomy.enable') }}</button>
        <button v-if="state.upgradeAvailable" type="button" :disabled="pending" @click="change('upgrade')">{{ $t('gameEconomy.upgrade') }} #{{ state.targetTick }}</button>
      </div>
      <button v-if="state.canGrant" type="button" :disabled="pending" @click="change('grant',!state.granted)">{{ $t(state.granted?'gameGrant.revoke':state.ownAipro?'gameWaiver.grant':'gameGrant.grant') }}</button>
    </template>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load">{{ $t('gameHub.failed') }}</button></p>
  </section>
</template>
