<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import { useAccountStore } from "@/stores/web3";
import { useModalStore } from "@/stores/common";
import { GlobalModalType } from "@/types";
const store = useAccountStore(),
  modal = useModalStore();
const player = computed(() => store.getAccountInfo);
const bridge = (
  window as Window & {
    tagclawLogin?: {
      challenge(): Promise<string>;
      complete(code: string): Promise<void>;
    };
  }
).tagclawLogin;
const challenge = ref("");
let mounted = false;
const message = ref(""),
  busy = ref(false);
watch(
  () => store.sessionVersion,
  () => {
    message.value = "";
  },
);
function login() {
  sessionStorage.setItem("login-redirect", "/bsc/desktop-account");
  modal.setModalVisible(true, GlobalModalType.Login);
}
onMounted(async () => {
  mounted = true;
  if (!bridge) return;
  try {
    const c = await bridge.challenge();
    if (!mounted) return;
    if (!/^[a-f0-9]{64}$/.test(c)) throw new Error();
    challenge.value = c;
    if (!player.value?.accessToken) login();
  } catch {
    message.value = "无法识别此登录窗口，请从 TagClaw Desktop 重新打开。";
  }
});
onBeforeUnmount(() => {
  mounted = false;
});
watch(
  [challenge, () => player.value?.twitterId, () => player.value?.accessToken],
  () => {
    if (
      mounted &&
      challenge.value &&
      player.value?.twitterId &&
      player.value?.accessToken
    )
      void approve();
  },
  { flush: "post" },
);
async function approve() {
  if (!bridge || !challenge.value || busy.value) return;
  const version = store.sessionVersion;
  busy.value = true;
  message.value = "";
  try {
    const a = player.value;
    if (!a?.accessToken || !a.twitterId) throw new Error();
    const r = await fetch("https://bsc-api.tagai.fun/tagclaw/desktop/code", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accesstoken: a.accessToken,
      },
      body: JSON.stringify({
        twitterId: a.twitterId,
        challenge: challenge.value,
      }),
      redirect: "error",
    });
    const reply = await r.json();
    if (!mounted || !store.isSessionCurrent(version)) return;
    if (!r.ok || !/^[a-f0-9]{64}$/.test(reply.data?.code)) throw new Error();
    await bridge.complete(reply.data.code);
  } catch {
    message.value = "未完成 TagAI 登录，请重试。";
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <main class="p-6">
    <h1>登录 TagClaw Desktop</h1>
    <p v-if="!bridge">请在 TagClaw Desktop 中点击「登录 TagAI 主账号」。</p>
    <template v-else
      ><p>
        登录后将自动返回 Desktop。本次登录不连接 Binance 钱包，也不授权交易。
      </p>
      <button v-if="!player?.accessToken" @click="login">登录 TagAI</button>
      <button v-else :disabled="busy" @click="approve">
        {{ busy ? "正在返回 Desktop…" : "继续登录 Desktop" }}
      </button></template
    >
    <p role="status">{{ message }}</p>
  </main>
</template>
