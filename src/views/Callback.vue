<script setup lang="ts">
import { studioPaymentReturn } from '@/utils/studioPaymentReturn'
import { isDesktopLoginPath } from '@/utils/desktopLogin'
import { useAccountStore } from "@/stores/web3";
import { onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import emitter from "@/utils/emitter";
import { takeBlinkLoginReturn } from '@/utils/blinkLoginReturn'

const router = useRouter();
const accStore = useAccountStore();

let finished = false
let fallbackTimer: ReturnType<typeof setTimeout> | null = null
const takingLonger = ref(false)
const pendingReturn = sessionStorage.getItem('login-redirect')
const desktopReturn = pendingReturn && isDesktopLoginPath(pendingReturn) ? pendingReturn : null
function resumeDesktopLogin() {
  if (!desktopReturn) return
  if (accStore.getAccountInfo?.accessToken) sessionStorage.removeItem('login-redirect')
  else sessionStorage.setItem('desktop-login-retry', '1')
  // Keep the browser attempt in sessionStorage. Never replay OAuth query parameters.
  void router.replace(desktopReturn)
}

const gameReturn = pendingReturn && /^\/(bsc|rh)\/pokemon\?state=[0-9a-f-]{36}$/.test(pendingReturn) ? pendingReturn : null

function retryGameLogin() {
  if (!gameReturn) return
  sessionStorage.setItem('pokemon-login-failed', '1')
  void router.replace(gameReturn)
}

const finish = () => {
  if (finished) return
  finished = true
  emitter.off('authSuccess', finish)
  emitter.off('authError', finish)
  if (fallbackTimer) clearTimeout(fallbackTimer)
  // Layout owns auth completion navigation. A second replace here used to
  // overwrite the original Blinks destination with '/'.
}

onMounted(() => {
  // Privy OAuth 回跳 URL 带 privy_oauth_* 参数，SDK 需要从 URL 读取完成换码。
  // 之前 onMounted 立即 replace 会在 SDK 处理前清掉参数（竞态→登录失败），
  // 改为等 SDK 发出 authSuccess/authError 后再跳，超时兜底。
  const hasOauthParams = /privy_oauth/.test(window.location.search)
  if (hasOauthParams) {
    emitter.on('authSuccess', finish)
    emitter.on('authError', finish)
    if (desktopReturn && accStore.getAccountInfo?.accessToken && accStore.getAccountInfo?.twitterId) {
      resumeDesktopLogin()
      return
    }
    // A slow mobile connection is not a completed login. Do not erase the
    // OAuth params or silently send users home after twelve seconds.
    fallbackTimer = setTimeout(() => { takingLonger.value = true }, 45000)
  } else {
    finish()
    if (desktopReturn) return resumeDesktopLogin()
    const path = studioPaymentReturn(sessionStorage.getItem('login-redirect')) || takeBlinkLoginReturn() || localStorage.getItem('current-route')
    localStorage.removeItem('current-route')
    router.replace(path ?? '/')
  }
});

onUnmounted(() => {
  emitter.off('authSuccess', finish)
  emitter.off('authError', finish)
  if (fallbackTimer) clearTimeout(fallbackTimer)
});
</script>
<template>
  <div class="w-full h-full flex justify-center items-center">
    <img v-if="!desktopReturn || !takingLonger" class="w-14 h-14 mr-3" src="~@/assets/loading.gif" alt="">
    <div>
      <template v-if="desktopReturn">
        <p role="status">{{ takingLonger ? '尚未收到登录结果' : '正在确认 TagAI 登录…' }}</p>
        <template v-if="takingLonger">
          <p class="mt-2 text-sm">可返回登录页重试。若 Studio 已提示超时，请从 Studio 重新发起登录。</p>
          <button type="button" class="mt-3 underline" @click="resumeDesktopLogin">返回 TagClaw Studio 登录页</button>
        </template>
      </template>
      <template v-else>
        Waiting for login...
        <p v-if="takingLonger" class="mt-2 text-sm">
          Login is taking longer than expected. Check your connection; keep this page open to complete login.
        </p>
        <button v-if="takingLonger && gameReturn" type="button" class="mt-2 underline" @click="retryGameLogin">
          返回游戏登录
        </button>
      </template>
    </div>
  </div>

</template>
