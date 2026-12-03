<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import { useAccountStore } from "@/stores/web3";
import { useModalStore } from "@/stores/common";
import { GlobalModalType } from "@/types";
import AuthTwitter from "@/components/login/AuthTwitter.vue";
import emitter from "@/utils/emitter";
import { useRoute } from "vue-router";
const store = useAccountStore(),
  modal = useModalStore();
const player = computed(() => store.getAccountInfo);
const route = useRoute();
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
function loginFailed() {
  sessionStorage.removeItem("desktop-login-retry");
  message.value = "TagAI 登录未完成，请重试。";
}
onMounted(async () => {
  mounted = true;
  emitter.on("desktopLoginFailed", loginFailed);
  if (sessionStorage.getItem("desktop-login-retry")) loginFailed();
  if (!player.value?.accessToken) sessionStorage.setItem("login-redirect", route.path);
  if (!bridge) return;
  try {
    const c = await bridge.challenge();
    if (!mounted) return;
    if (!/^[a-f0-9]{64}$/.test(c)) throw new Error();
    challenge.value = c;
  } catch {
    message.value = "无法识别此登录窗口，请从 TagClaw Desktop 重新打开。";
  }
});
onBeforeUnmount(() => {
  mounted = false;
  emitter.off("desktopLoginFailed", loginFailed);
});
watch(
  [challenge, () => player.value?.twitterId, () => player.value?.accessToken, () => modal.modalVisible],
  () => {
    if (
      mounted &&
      challenge.value &&
      player.value?.twitterId &&
      player.value?.accessToken && !(modal.modalVisible && modal.modalType === GlobalModalType.CreateUserInfo)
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
    if (r.status === 404) {
      if (mounted) message.value = "已登录 TagAI，但桌面会话服务尚未开放。";
      return;
    }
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
  <main aria-label="TagAI 登录" class="mx-auto max-w-md p-6 overflow-y-auto h-full">
    <h1 class="text-xl font-bold">登录 TagAI 主账号</h1>
    <AuthTwitter v-if="!player?.accessToken" />
    <template v-else-if="bridge">
      <p>{{ busy ? "正在返回 TagClaw Desktop…" : "已登录 TagAI" }}</p>
      <button v-if="message" :disabled="busy" @click="approve">重试返回 Desktop</button>
    </template>
    <p v-else>已登录 TagAI。</p>
    <p role="status">{{ message }}</p>
  </main>
</template>
