<script setup lang="ts">
import { useModalStore } from '@/stores/common'
import { GlobalModalType } from '@/types'
import CreateCoinModal from '@/components/common/CreateCoinModal.vue'
import CreateTweetModal from '@/components/common/CreateTweetModal.vue'
import CreateSpaceModal from '@/components/common/CreateSpaceModal.vue'
import AuthTwitter from '@/components/login/AuthTwitter.vue'
import BondEthModal from '@/components/login/BondEthModal.vue'
import ChoseWallet from '@/components/login/ChoseWallet.vue'
import RegisterSteem from '@/components/login/RegisterSteem.vue'
import SteemLink from '@/components/login/SteemLink.vue'
import { useAccountStore } from '@/stores/web3'
import CreateIPShareModal from '@/components/common/CreateIPShareModal.vue'
import CreatePredictModal from '@/components/common/CreatePredictModal.vue'
import ModifyCoinModal from '@/components/common/ModifyCoinModal.vue'
import CreateUserInfo from '@/components/login/CreateUserInfo.vue'
import PredictTradeModal from '@/components/common/PredictTradeModal.vue'
import PredictLiquidityModal from '@/components/common/PredictLiquidityModal.vue'

import TradeCurationRewardsModal from '@/components/feed/TradeCurationRewardsModal.vue'

import { watch } from 'vue'
import { useChainStore } from '@/stores/chain'
import { API_BASE_URL } from '@/config/api'
import { steemLinkReady } from '@/composables/steemLinkReady'

const modalStore = useModalStore()
const accounts = useAccountStore()
const chains = useChainStore()
watch([() => accounts.getAccountInfo?.twitterId, () => chains.activeChainId], ([id, chain], _, cleanup) => {
  steemLinkReady.value = false
  if (!id || !chain || ![0, 1, 5].includes(accounts.getAccountInfo.accountType ?? 0)) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  fetch(API_BASE_URL + '/register/steem', {
    signal: controller.signal, headers: { 'X-Chain-Id': String(chain) }, cache: 'no-store'
  }).then(r => r.ok ? r.json() : null).then(data => {
    if (!controller.signal.aborted && data?.steemLink === true) steemLinkReady.value = true
  }).catch(() => { /* Keep the original registration flow on older servers. */ })
}, { immediate: true })
</script>

<template>
  <!-- Keep modal reactivity in this Vue component, not the outer React slot
       containing the route outlet. Opening/closing it must not rebuild pages. -->
  <el-dialog v-model="modalStore.modalVisible"
             :close-on-click-modal="modalStore.modalCloseEnable"
             :close-on-press-escape="modalStore.modalCloseEnable"
             :modal-class="`overlay-white ${modalStore.modalType===GlobalModalType.Login?'modal-gradient-bg':''}`"
             :class="modalStore.modalType===GlobalModalType.PredictTrade
               ? 'max-w-[900px] rounded-[20px]'
               : modalStore.modalType===GlobalModalType.TradeCurationRewards
                 ? 'max-w-[600px] rounded-[20px]'
                 : modalStore.modalType===GlobalModalType.CreateCoin
                 ? 'max-w-[720px] rounded-[24px] create-token-dialog'
                 : 'max-w-[500px] rounded-[20px]'"
             width="90%" :show-close="false" align-center destroy-on-close>
    <TradeCurationRewardsModal v-if="modalStore.modalType===GlobalModalType.TradeCurationRewards"/>
    <CreateCoinModal v-if="modalStore.modalType===GlobalModalType.CreateCoin"/>
    <CreateTweetModal v-if="modalStore.modalType===GlobalModalType.CreateTweet" :default-tick="false"/>
    <CreateSpaceModal v-if="modalStore.modalType===GlobalModalType.CreateTweetSpace" :default-tick="false"/>
    <AuthTwitter v-if="modalStore.modalType===GlobalModalType.Login" :pokemon="modalStore.modalParams?.pokemon"/>
    <BondEthModal v-if="modalStore.modalType===GlobalModalType.BondEth"/>
    <ChoseWallet @chosedWallet="modalStore.setModalVisible(false)" v-if="modalStore.modalType === GlobalModalType.ChoseWallet"/>
    <template v-if="modalStore.modalType === GlobalModalType.Register">
      <SteemLink v-if="steemLinkReady"/>
      <RegisterSteem v-else/>
    </template>
    <CreateIPShareModal v-if="modalStore.modalType === GlobalModalType.CreateIPShare"/>
    <CreatePredictModal v-if="modalStore.modalType === GlobalModalType.CreatePredict"/>
    <ModifyCoinModal v-if="modalStore.modalType === GlobalModalType.ModifyCoin"/>
    <CreateUserInfo v-if="modalStore.modalType === GlobalModalType.CreateUserInfo"/>
    <PredictTradeModal v-if="modalStore.modalType === GlobalModalType.PredictTrade"/>
    <PredictLiquidityModal v-if="modalStore.modalType === GlobalModalType.PredictLiquidity"/>
  </el-dialog>
</template>
