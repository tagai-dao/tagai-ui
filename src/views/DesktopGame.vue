<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
const route = useRoute(),
  game = ref<{
    id: string;
    title: string;
    authorId: string;
    playKey?: string;
    version?: string;
  } | null>(null),
  error = ref("");
const playing = ref(false),
  reload = ref(0),
  unavailable = ref(false);
const playUrl = computed(() => {
  const key = game.value?.playKey,
    domain = String(import.meta.env.VITE_TAGCLAW_GAME_PLAYER_DOMAIN || "")
      .trim()
      .toLowerCase();
  if (!key || !/^[0-9a-f]{48}$/.test(key) || !domain) return "";
  if (import.meta.env.DEV && /^localhost:[0-9]+$/.test(domain))
    return "http://" + domain + "/g/" + key + "/index.html";
  if (
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(domain) ||
    /(^|\.)tagai\.fun$/.test(domain)
  )
    return "";
  return "https://" + domain + "/g/" + key + "/index.html";
});
const base = "https://bsc-api.tagai.fun/tagclaw/desktop/games/";
watch(
  [() => route.params.id, reload],
  async ([id], _, cleanup) => {
    const abort = new AbortController();
    cleanup(() => abort.abort());
    game.value = null;
    playing.value = false;
    error.value = "";
    unavailable.value = false;
    try {
      if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id)) {
        unavailable.value = true;
        return;
      }
      const r = await fetch(base + id, {
        signal: abort.signal,
        cache: "no-store",
      });
      if (r.status === 404) {
        if (!abort.signal.aborted) unavailable.value = true;
        return;
      }
      if (!r.ok) throw new Error();
      const g = await r.json();
      if (g.id !== id) throw new Error();
      if (!abort.signal.aborted) game.value = g;
    } catch {
      if (!abort.signal.aborted)
        error.value = "暂时无法载入游戏，请检查网络后重试。";
    }
  },
  { immediate: true },
);
</script>
<template>
  <main class="p-6">
    <template v-if="game"
      ><h1>{{ game.title }}</h1>
      <p>TagAI 作者 #{{ game.authorId }}</p>
      <p v-if="game.version">构建版本 {{ game.version.slice(0, 12) }}</p>
      <button v-if="playUrl && !playing" @click="playing = true">
        开始试玩
      </button>
      <template v-if="playUrl && playing"
        ><iframe
          :src="playUrl"
          :title="game.title"
          sandbox="allow-scripts allow-pointer-lock"
          referrerpolicy="no-referrer"
          class="game-frame"
        ></iframe
        ><button @click="playing = false">退出试玩</button></template
      >
      <p v-if="!playUrl">此版本尚未开放网页试玩。</p>
      <a :href="base + game.id + '/download'" download>下载游戏构建包（ZIP）</a>
    </template>
    <p v-else-if="unavailable" role="status">作品不存在或已下架。</p>
    <p v-else-if="error" role="alert">
      {{ error }} <button @click="reload++">重试</button>
    </p>
    <p v-else role="status">正在载入游戏…</p>
  </main>
</template>
<style scoped>
.game-frame {
  display: block;
  width: 100%;
  height: min(70vh, 720px);
  min-height: 260px;
  border: 0;
  background: #101116;
  border-radius: 12px;
  margin: 12px 0;
}
</style>
