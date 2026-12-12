<script setup lang="ts">
import { studioPaymentReturn } from '@/utils/studioPaymentReturn'
import { isStorageQuotaError, clearPublicSnapshots } from '@/utils/publicSnapshot'
import {RouterView, useRouter} from "vue-router";
import TopBar from "@/layout/TopBar.vue";
import TabBar from "@/layout/TabBar.vue";
import LeftSidebar from "@/layout/LeftSidebar.vue";
import GlobalModal from '@/layout/GlobalModal.vue';
import {useModalStore} from "@/stores/common";
import {GlobalModalType} from "@/types";
import {onMounted, onUnmounted, ref, watch} from "vue";
import emitter from "@/utils/emitter";
import {applyPureReactInVue} from "veaury";
import ReactApp from "@/react_app/App.jsx";
import {EthWalletState, useAccountStore} from "@/stores/web3";
import {handleErrorTip, notify} from "@/utils/notify";
import {usePrivyStore} from "@/stores/privy";
import {isAddress} from "viem";
import {useAccount} from "@/composables/useAccount";
import {sleep} from "@/utils/helper";
import {getUserProfile} from "@/apis/api";
import SearchBar from "@/components/common/SearchBar.vue";
import LanguageSwitcher from "@/components/common/LanguageSwitcher.vue";
import ChainSwitcher from "@/components/common/ChainSwitcher.vue";
import { clearBlinkLoginReturn, takeBlinkLoginReturn } from '@/utils/blinkLoginReturn'
import { isDesktopLoginPath } from '@/utils/desktopLogin'

const router = useRouter();
const pendingReturn = () => sessionStorage.getItem('login-redirect')
const accStore = useAccountStore();
const { updateVPOP } = useAccount();
const privyStore = usePrivyStore();
const newLogin = ref(false);
const walletReady = ref(false);
const modalStore = useModalStore()

const WrappedReactComponent = applyPureReactInVue(ReactApp);

const handleReactLoginSuccess = async (accInfo: any) => {
  if (accStore.loggingOut) return
  // Only X logins may consume the Blinks return target.
  if ([1, 5].includes(Number(accInfo.accountType))) clearBlinkLoginReturn()
  accStore.setAccount(accInfo)
  emitter.emit('login', true);

  newLogin.value = true;
  if (accInfo.accountType === 1 && accInfo.isNew === 1) {
    // api 获取用户信息，如果是新用户（username为空），则创建用户，弹出login/CreateUserInfo组件
    // 如果用户已创建，将用户信息accStore.setAccount，并调用setWallet
    modalStore.setModalVisible(true, GlobalModalType.CreateUserInfo)
    finishNewLoginIfNeeded()
    return;
  }

  // Application authentication must not wait for an embedded-wallet provider.
  // Wallet initialization continues reactively when Privy publishes it.
  finishNewLoginIfNeeded()
}

/** 用户已用 MetaMask 等插件连上（非 Privy） */
const isPluginWalletConnected = () => {
  const walletType = accStore.ethWalletType
  return (
    accStore.ethConnectState === EthWalletState.Connected &&
    !!accStore.ethConnectAddress &&
    !!walletType &&
    walletType !== 'privy' &&
    walletType !== 'none'
  )
}

/** 登录流程收尾：关登录窗 + 回跳；只应调用一次 */
const finishNewLoginIfNeeded = () => {
  if (!newLogin.value) return
  if (modalStore.modalType === GlobalModalType.Login) {
    modalStore.setModalVisible(false)
  }
  // 消费掉 newLogin，避免后续 walletProvider 再次走登录收尾跳转
  newLogin.value = false
  const guardRedirect = sessionStorage.getItem('login-redirect')
  sessionStorage.removeItem('login-redirect')
  const blinkReturn = takeBlinkLoginReturn()
  const legacyReturn = localStorage.getItem('current-route')
  localStorage.removeItem('current-route')
  const gameReturn = guardRedirect && /^\/(bsc|rh)\/pokemon\?state=[0-9a-f-]{36}$/.test(guardRedirect) ? guardRedirect : null
  router.replace(studioPaymentReturn(guardRedirect) || (isDesktopLoginPath(guardRedirect) && guardRedirect) || gameReturn || blinkReturn || guardRedirect || legacyReturn || '/')
}

// 只有当推特登录和钱包准备好了才需要设置钱包或者新绑定钱包
const setWallet = async () => {
  const session = accStore.sessionVersion
  if (!accStore.isSessionCurrent(session)) return
  if (!accStore.getAccountInfo?.twitterId || !privyStore.ethersProvider) return
  // The login coordinator creates and verifies the embedded wallet before
  // publishing its address. Do not start a competing signature-based bind.
  if (privyStore.walletBinding) return

  // 插件已连上：Privy walletProvider 回调绝不能改连接态，否则交易又弹 ChoseWallet
  if (isPluginWalletConnected()) {
    finishNewLoginIfNeeded()
    return
  }

  // 账户绑定的是插件钱包地址：只由 ChoseWallet 管理连接，不要 initWallet / 强制 Disconnect 已连状态
  const isManualPluginAccount =
    accStore.getAccountInfo.walletType === 0 &&
    !!accStore.getAccountInfo.ethAddr &&
    isAddress(accStore.getAccountInfo.ethAddr)

  if (isManualPluginAccount) {
    // 未连插件时标 Disconnect，便于 UI 提示去连；已连则上面已 return
    accStore.ethConnectState = EthWalletState.Disconnect
    finishNewLoginIfNeeded()
    return
  }

  try {
    accStore.ethConnectState = EthWalletState.Connecting;
    walletReady.value = true;
    const accounts = await privyStore.ethersProvider.request({
      method: 'eth_requestAccounts'
    });
    if (!accStore.isSessionCurrent(session) || !accStore.getAccountInfo) return
    // await 期间用户可能已用插件连上，再次保护
    if (isPluginWalletConnected()) return

    const connectedAddr = accounts[0];
    if (privyStore.walletBinding) {
      // Email/Twitter login is binding through its Privy access token. Only
      // initialize the client here; the binding effect owns the backend write.
      await privyStore.initWallet()
    } else if (accStore.getAccountInfo.walletType === 0 && !accStore.getAccountInfo.ethAddr) {
      await useAccount().bondEthAddress()
    } else if (accStore.getAccountInfo.accountType !== 5 && accStore.getAccountInfo.walletType === 1 &&
        accStore.getAccountInfo.ethAddr?.toLowerCase() !== connectedAddr?.toLowerCase()) {
      await useAccount().bondEthAddress();
    } else {
      await privyStore.initWallet()
    }
  } catch (error) {
      if (!accStore.isSessionCurrent(session)) return
      console.error('Failed to set wallet:', error)
      handleErrorTip(error)
      await sleep(3)
  } finally {
    if (accStore.isSessionCurrent(session)) finishNewLoginIfNeeded()
  }
}

const handleReactLoginError = async (error?: any) => {
  const desktopReturn = sessionStorage.getItem('login-redirect')
  if (studioPaymentReturn(desktopReturn)) {
    await router.replace(studioPaymentReturn(desktopReturn)!)
    return
  }
  if (isDesktopLoginPath(desktopReturn)) {
    sessionStorage.setItem('desktop-login-retry', '1')
    if (router.currentRoute.value.path !== desktopReturn) await router.replace(desktopReturn!)
    else emitter.emit('desktopLoginFailed')
    return
  }
  // 透出后端真实错误（auth.js 各拒绝分支均返回 {error} + 业务码 301），
  // 否则只有写死的 Please try again，无法定位问题
  const serverMsg = typeof error === 'string'
    ? error
    : error?.data?.error || error?.data?.message || error?.message
  if (isStorageQuotaError(error) || isStorageQuotaError(serverMsg)) {
    clearPublicSnapshots()
    notify({ title: '登录暂未完成', message: '浏览器站点存储空间不足。请重试登录；如果仍失败，请在另一个浏览器中打开游戏，使用同一 TagAI 账号登录。', type: 'error' })
    const gameReturn = sessionStorage.getItem('login-redirect')
    if (gameReturn && /^\/(bsc|rh)\/pokemon\?state=[0-9a-f-]{36}$/.test(gameReturn)) {
      await router.replace(gameReturn)
    }
    return
  }
  notify({
    title: 'Login failed',
    message: serverMsg ? String(serverMsg) : 'Please try again',
    type: 'error'
  });
  console.error('Failed to login tip', error)
  const gameReturn = sessionStorage.getItem('login-redirect')
  if (gameReturn && /^\/(bsc|rh)\/pokemon\?state=[0-9a-f-]{36}$/.test(gameReturn)) {
    sessionStorage.setItem('pokemon-login-failed', '1')
    await router.replace(gameReturn)
    return
  }
  await sleep(1)
  accStore.clear();
  router.replace(takeBlinkLoginReturn() || localStorage.getItem('current-route') || '/')
}

const handleWalletProvider = async (provider: any) => {
  if (accStore.loggingOut || !accStore.getAccountInfo) return
  usePrivyStore().ethersProvider = provider
}

const handleWalletError = (error?: any) => {
  console.error('Embedded wallet setup failed:', error)
  handleErrorTip(error)
}

// Account data and the embedded-wallet provider arrive independently. Drive
// initialization from their shared reactive state so neither event can be lost.
watch(
  () => [accStore.getAccountInfo?.twitterId, privyStore.ethersProvider, privyStore.walletBinding] as const,
  ([twitterId, provider]) => {
    if (twitterId && provider) void setWallet()
  },
  { immediate: true, flush: 'post' }
)

const cachedComponents = ref(['HomeView'])
// Subscribe before mounting the React child: an existing Privy session can
// complete OAuth during child mount, before this parent's onMounted runs.
emitter.on('authSuccess', handleReactLoginSuccess);
emitter.on('authError', handleReactLoginError);
emitter.on('walletError', handleWalletError);
emitter.on('walletProvider', handleWalletProvider);
onUnmounted(() => {
  emitter.off('authSuccess', handleReactLoginSuccess);
  emitter.off('authError', handleReactLoginError);
  emitter.off('walletError', handleWalletError);
  emitter.off('walletProvider', handleWalletProvider);
});
onMounted( () => {
  emitter.on('setPageAliveState', async (params: any) => {
    if(params.isAlive) cachedComponents.value.push(params.pageName)
    else {
      const index = cachedComponents.value.indexOf(params.pageName)
      if(index > -1) cachedComponents.value.splice(index, 1)
    }
  })
})
</script>

<template>
  <WrappedReactComponent>
    <main class="w-full h-full">
      <!-- A single route outlet serves both breakpoints. CSS-hidden outlets still
           mount pages and used to race each other when refreshing shared lists. -->
      <router-view v-if="$route.name === 'desktop-login' || ($route.name === 'privy-callback' && (isDesktopLoginPath(pendingReturn()) || studioPaymentReturn(pendingReturn())))" />
      <div v-else class="flex h-full">
        <!-- 左侧边栏 - 根据路由 meta 控制显示 -->
        <div v-if="$route.meta.tabBar !== false" class="hidden web:flex">
          <LeftSidebar />
        </div>
        
        <!-- 主内容区 -->
        <div class="relative w-full min-w-0 flex-1 flex flex-col overflow-hidden max-w-[1200px] mx-auto web:max-w-none">
          <!-- PC 端不显示 TopBar，移动端显示 -->
          <div class="web:hidden">
            <TopBar v-show="$route.meta.topBar"/>
          </div>
          <!-- PC 端顶部栏：搜索框和语言切换 - 根据路由 meta 控制显示 -->
          <div v-if="$route.meta.topBar !== false" class="hidden web:flex min-h-[72px] items-center gap-6 px-6 py-3 border-b border-gray-200 bg-surface">
            <div class="min-w-0 flex-1 max-w-[720px] xl:max-w-[800px]">
              <SearchBar />
            </div>
            <div class="ml-auto flex shrink-0 items-center gap-2">
              <ChainSwitcher variant="compact" />
              <LanguageSwitcher />
            </div>
          </div>
          <div class="flex-1 min-h-0 overflow-hidden">
            <router-view v-slot="{ Component }">
              <keep-alive :include="cachedComponents">
                <component :is="Component" :key="$route.name"/>
              </keep-alive>
            </router-view>
          </div>
          <div v-if="$route.meta.tabBar && $route.name !== 'tag-detail'" class="web:hidden">
            <TabBar />
          </div>
        </div>
      </div>

      <GlobalModal />
    </main>
  </WrappedReactComponent>
</template>

<style scoped>

</style>
