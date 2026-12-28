<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue";
import { useAccountStore } from "@/stores/web3";
import { useModalStore } from "@/stores/common";
import { GlobalModalType } from "@/types";
import AuthTwitter from "@/components/login/AuthTwitter.vue";
import emitter from "@/utils/emitter";
import { useRoute, useRouter } from "vue-router";
const store = useAccountStore(),
  modal = useModalStore();
const player = computed(() => store.getAccountInfo);
const route = useRoute();
const router = useRouter();
const bridge = (
  window as Window & {
    tagclawLogin?: {
      challenge(): Promise<string>;
      complete(code: string): Promise<void>;
    };
  }
).tagclawLogin;
const challenge = ref("");
const hex = /^[a-f0-9]{64}$/;
const dfOrigin = "https://df.tagai.fun";
const browserAttemptKey = "tagclaw-desktop-browser-attempt";
type BrowserAttempt = { port: string; state: string; challenge: string; expires: number };
const browserAttempt = ref<BrowserAttempt>();
const destination = computed(() => ["df", "18649"].includes(browserAttempt.value?.port ?? "") ? "Dark Forest" : "TagClaw Studio");

function validAttempt(attempt?: Partial<BrowserAttempt>): attempt is BrowserAttempt {
  return typeof attempt?.port === "string" && (attempt.port === "df" ||
    (/^[1-9][0-9]{0,4}$/.test(attempt.port) && Number(attempt.port) <= 65535)) && typeof attempt.state === "string" && hex.test(attempt.state) &&
    typeof attempt.challenge === "string" && hex.test(attempt.challenge) &&
    typeof attempt.expires === "number" && attempt.expires > Date.now();
}

async function restoreBrowserAttempt() {
  const { studio_port, studio_state: state, studio_challenge: challenge, df_web } = route.query;
  const port = df_web === "1" && studio_port === undefined ? "df" : studio_port;
  if (df_web !== undefined || port !== undefined || state !== undefined || challenge !== undefined) {
    sessionStorage.removeItem(browserAttemptKey);
    const attempt = { port, state, challenge, expires: Date.now() + 5 * 60_000 };
    if ((df_web !== undefined && (df_web !== "1" || studio_port !== undefined)) ||
        studio_port === "df" || typeof port !== "string" || typeof state !== "string" || typeof challenge !== "string" ||
        !validAttempt({ port, state, challenge, expires: attempt.expires })) {
      message.value = "此登录请求无效，请返回原页面重新发起。";
      return;
    }
    const approved = { port, state, challenge, expires: attempt.expires };
    sessionStorage.setItem(browserAttemptKey, JSON.stringify(approved));
    browserAttempt.value = approved;
    await router.replace({ path: route.path });
    return;
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(browserAttemptKey) || "null");
    if (validAttempt(saved)) browserAttempt.value = saved;
    else sessionStorage.removeItem(browserAttemptKey);
  } catch {
    sessionStorage.removeItem(browserAttemptKey);
  }
}

function returnToStudio(attempt: BrowserAttempt, code: string) {
  const origin = attempt.port === "df" ? dfOrigin : "http://127.0.0.1:" + attempt.port;
  const callback = new URL("/tagclaw/desktop/callback", origin);
  callback.hash = new URLSearchParams({ state: attempt.state, code }).toString();
  sessionStorage.removeItem(browserAttemptKey);
  location.replace(callback.href);
}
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
  if (!bridge) {
    await restoreBrowserAttempt();
    return;
  }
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
  const attempt = browserAttempt.value;
  if (busy.value || (!bridge && !attempt) || (bridge && !challenge.value)) return;
  if (!bridge && !validAttempt(attempt)) {
    message.value = "此登录请求已过期，请返回原页面重新发起。";
    return;
  }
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
        challenge: attempt?.challenge || challenge.value,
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
    if (attempt) returnToStudio(attempt, reply.data.code);
    else await bridge?.complete(reply.data.code);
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
    <AuthTwitter v-if="!player?.accessToken" desktop />
    <template v-else-if="browserAttempt">
      <p>将使用 {{ player.twitterName || player.twitterId }} 登录 {{ destination }}。</p>
      <button type="button" class="mt-4 rounded-lg border px-4 py-2"
        :disabled="busy || (modal.modalVisible && modal.modalType === GlobalModalType.CreateUserInfo)"
        @click="approve">{{ busy ? "正在授权…" : "继续到 " + destination }}</button>
    </template>
    <template v-else-if="bridge">
      <p>{{ busy ? "正在返回 TagClaw Desktop…" : "已登录 TagAI" }}</p>
      <button v-if="message" :disabled="busy" @click="approve">重试返回 Desktop</button>
    </template>
    <p v-else>已登录 TagAI。请从 Studio 发起登录，再返回此页授权。</p>
    <p role="status">{{ message }}</p>
  </main>
</template>
