<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { getAccessToken } from '@privy-io/react-auth'
import { useAccountStore } from '@/stores/web3'
import { useModalStore } from '@/stores/common'
import { usePrivyStore } from '@/stores/privy'
import { GlobalModalType } from '@/types'
import emitter from '@/utils/emitter'

const gameOrigin = 'https://pokemon.tagai.fun'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const route = useRoute()
const accounts = useAccountStore()
const wallet = usePrivyStore()
const modal = useModalStore()
const flow = computed(() => typeof route.query.state === 'string' && uuid.test(route.query.state) ? route.query.state : '')
const account = computed(() => accounts.getAccountInfo)
const busy = ref(false)
const completedFlow = ref('')
const communityDone = computed(() => !!flow.value && completedFlow.value === flow.value)
function closeAuthorization() {
  window.close()
}
const status = ref('')
let retryWhenReady = false
let automaticFlow = ''
let retriedAfterBinding = false

function openLogin() {
  sessionStorage.setItem('login-redirect', `/bsc/pokemon?state=${flow.value}`)
  modal.setModalVisible(true, GlobalModalType.Login, { pokemon: true })
}

async function enterGame() {
  const player = account.value
  if (!flow.value || busy.value || communityDone.value) return
  const requestFlow = flow.value
  if (!player?.twitterId || !player.accessToken) {
    status.value = 'TagAI 登录信息尚未就绪，请完成登录。'
    openLogin()
    return
  }
  const session = accounts.sessionVersion
  busy.value = true
  status.value = '正在核对 TagAI 账户…'
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const privyAccessToken = await Promise.race([
      getAccessToken(),
      new Promise<never>((_,reject) => { timer=setTimeout(() => reject(new Error('登录验证超时，请重试。')),15000) }),
    ]).finally(() => clearTimeout(timer))
    if (!accounts.isSessionCurrent(session)) { status.value='账号已切换，请重新验证。'; return }
    if (!privyAccessToken) {
      status.value = '请重新使用 X 或邮箱登录。'
      openLogin()
      return
    }
    const res = await fetch(gameOrigin + '/auth/authorize', {
      method: 'POST', signal:AbortSignal.timeout(20000),
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({flow: flow.value, twitterId: String(player.twitterId), accessToken: player.accessToken, privyAccessToken}),
    })
    const reply = await res.json()
    if (!accounts.isSessionCurrent(session)) { status.value='账号已切换，请重新验证。'; return }
    if (requestFlow !== flow.value) return
    // TagClaw polls app-finish in the original tab. Never navigate the popup to the standalone game.
    if (res.ok && reply.native === true) {
      completedFlow.value = requestFlow
      closeAuthorization()
      return
    }
    if (res.ok && typeof reply.code === 'string' && uuid.test(reply.code)) {
      status.value = '正在返回游戏…'
      location.replace(gameOrigin + '/#code=' + reply.code)
    } else if (reply.error === 'wallet_pending') {
      // Only request a new binding when no TagAI wallet has been registered.
      // Existing external wallets need explicit migration in the account page.
      if (wallet.walletBinding) {
        status.value = '正在准备 Privy 钱包…'
      } else if (!retriedAfterBinding && !player.ethAddr && !wallet.walletBinding && (Number(player.accountType) === 0 || Number(player.accountType) === 1)) {
        retriedAfterBinding = true
        emitter.emit('privyWalletBindingRequested', {
          identity: String(player.twitterId), accountType: Number(player.accountType), userInfo: player,
        })
        status.value = '正在准备 Privy 钱包…'
      } else {
        status.value = 'Privy 钱包尚未完成验证，请检查 TagAI 钱包设置后重试。'
      }
    } else {
      status.value = reply.error === 'expired'
        ? '登录请求已过期，请从游戏入口重新开始。'
        : '暂时无法验证 TagAI 登录，请重新登录或稍后重试。'
    }
  } catch {
    status.value = '连接游戏服务器失败，请稍后重试。'
  } finally {
    busy.value = false
    if (retryWhenReady) {
      retryWhenReady = false
      if (status.value !== '正在返回游戏…') void enterGame()
    }
  }
}

watch(() => [flow.value, wallet.sdkReady, wallet.walletBinding, account.value?.twitterId, account.value?.accessToken] as const,
  ([id, ready, binding, identity, token], previous) => {
    if (!id || !ready) return
    if (automaticFlow !== id) {
      automaticFlow = id
      const failed = sessionStorage.getItem('pokemon-login-failed') === '1'
      sessionStorage.removeItem('pokemon-login-failed')
      if (failed) status.value = 'X 授权未完成，请重试或使用邮箱验证码。'
      if (!identity || !token || failed) openLogin()
      else status.value = '请选择继续使用当前账号，或重新登录以切换账号。'
    } else if (identity && token && !binding && (previous?.[2] || previous?.[3] !== identity || previous?.[4] !== token)) {
      if (busy.value) retryWhenReady = true
      else void enterGame()
    }
  }, { immediate: true, flush: 'post' })
</script>

<template>
  <section class="mx-auto flex h-full max-w-lg flex-col items-start justify-center gap-4 overflow-auto p-6">
    <h1 class="text-h3">Pokémon FireRed AIPRO</h1>
    <template v-if="communityDone">
      <p role="status">授权成功，请返回原来的 TagClaw 游戏标签页继续试玩。</p>
      <button type="button" class="underline" @click="closeAuthorization">关闭此页</button>
    </template>
    <template v-else>
    <p>使用 X 或邮箱登录。首次使用 TagAI 将创建账号并准备 Privy 钱包。</p>
    <a v-if="!flow" :href="gameOrigin" class="underline">返回游戏入口</a>
    <template v-else>
      <button v-if="account?.twitterId && account.accessToken" type="button" class="rounded bg-gradient-primary px-5 py-3 font-semibold text-white disabled:opacity-60"
        :disabled="busy" @click="enterGame">
        {{ busy ? '正在验证登录…' : '继续使用 ' + (account?.twitterUsername || account?.twitterId || '当前账号') }}
      </button>
      <button v-else type="button" class="rounded bg-gradient-primary px-5 py-3 font-semibold text-white disabled:opacity-60" @click="openLogin">
        使用 X 或邮箱登录
      </button>
      <button v-if="account" type="button" class="underline" @click="openLogin">重新登录或切换账户</button>
      <p role="status">{{ status }}</p>
      <a :href="gameOrigin" class="underline">返回游戏入口</a>
    </template>
    </template>
  </section>
</template>
