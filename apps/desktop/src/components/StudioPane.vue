<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from "vue";
import GameStudio from "./GameStudio.vue";
const props = defineProps<{
  request: { tab: string; id: number };
  preferencesOnly?: boolean;
  obscured: boolean;
  accountName: string;
  accountId?: string;
  modelLabel: string;
  accountError: string;
}>();
const emit = defineEmits<{ accountSettings: []; preferences: [] }>();
const pane = ref<HTMLElement>(),
  loading = ref(true),
  failure = ref(""),
  drafts = ref(false);
let observer: ResizeObserver,
  revision = 0,
  unsubscribe = () => {};
const community = ref(false),
  mine = ref(false),
  games = ref<any[]>([]),
  project = ref(false),
  publishing = ref(false),
  receipt = ref(""),
  note = ref("");
async function publish() {
  if (publishing.value) return;
  publishing.value = true;
  note.value = "";
  receipt.value = "";
  try {
    receipt.value = (await window.tagclaw.invoke("desktop.publish")) || "";
  } catch (e: any) {
    note.value = e.message;
  } finally {
    publishing.value = false;
  }
}
function gameLink(id: string) {
  if (/^[a-f0-9]{64}$/.test(id))
    void window.tagclaw
      .invoke("external.open", { url: "https://tagai.fun/bsc/games/" + id })
      .catch((e) => (note.value = e.message));
}
async function withdraw(id: string) {
  if (publishing.value) return;
  publishing.value = true;
  note.value = "";
  try {
    if (await window.tagclaw.invoke("desktop.unpublish", { id })) {
      games.value = games.value.filter((game) => game.id !== id);
      note.value = "游戏已从 TagAI 下架，本机项目仍保留。";
    }
  } catch (e: any) {
    note.value = e.message;
  } finally {
    publishing.value = false;
  }
}
function layout() {
  const r = pane.value?.getBoundingClientRect();
  const bounds =
    r &&
    !community.value &&
    !props.obscured &&
    !props.accountError &&
    !drafts.value &&
    !failure.value &&
    !loading.value
      ? { x: r.x, y: r.y, width: r.width, height: r.height }
      : null;
  void window.tagclaw.invoke("studio.layout", { bounds }).catch(() => {});
}
async function open(tab: string) {
  const id = ++revision;
  community.value = tab === "community";
  project.value = false;
  note.value = "";
  receipt.value = "";
  drafts.value = false;
  loading.value = true;
  failure.value = "";
  layout();
  try {
    if (community.value) {
      games.value = [];
      const rows = await window.tagclaw.invoke("desktop.games", {
        mine: mine.value,
      });
      if (id === revision) games.value = rows;
    } else {
      const resumed = await window.tagclaw.invoke("studio.navigate", { tab });
      if (resumed && id === revision) project.value = true;
    }
  } catch (e: any) {
    if (id === revision) failure.value = e.message;
  } finally {
    if (id === revision) {
      loading.value = false;
      await nextTick();
      layout();
    }
  }
}
watch(
  () => props.request,
  (request) => void open(request.tab),
);
watch(
  () => props.accountId,
  () => {
    mine.value = false;
    if (community.value) void open("community");
  },
);
watch(() => [props.obscured, props.accountError, drafts.value], layout, {
  flush: "post",
});
onMounted(() => {
  observer = new ResizeObserver(layout);
  if (pane.value) observer.observe(pane.value);
  window.addEventListener("resize", layout);
  unsubscribe = window.tagclaw.subscribe((e) => {
    if (e.type === "studio-route") {
      if (e.accountPage) emit("accountSettings");
      else if (e.tab === "settings" && !props.preferencesOnly) emit("preferences");
      project.value = !!e.project;
      if (e.tab === "community" && !community.value) void open("community");
    }
    if (e.type === "studio-review-game" && project.value) void publish();
    if (e.type === "studio-crash") {
      failure.value = e.message;
      layout();
    }
  });
  void open(props.request.tab);
});
onBeforeUnmount(() => {
  ++revision;
  unsubscribe();
  observer?.disconnect();
  window.removeEventListener("resize", layout);
  void window.tagclaw.invoke("studio.layout", { bounds: null }).catch(() => {});
});
</script>
<template>
  <div class="studio-shell">
    <div v-if="!preferencesOnly" class="studio-tools">
      <span class="studio-identity"
        >TagAI · {{ accountName || "未登录" }} · {{ modelLabel }}</span
      >
      <button @click="$emit('preferences')">设置</button>
      <button
        v-if="project && !community"
        :disabled="publishing"
        @click="publish"
      >
        {{ publishing ? "正在准备发布…" : "发布到 TagAI" }}
      </button>
      <button v-if="receipt" @click="gameLink(receipt)">
        已发布 · 查看 TagAI 作品
      </button>
      <button @click="drafts = !drafts">
        {{ drafts ? "返回 IDE" : "草稿工具" }}
      </button>
    </div>
    <p v-if="note" role="alert">{{ note }}</p>
    <p v-if="accountError" class="studio-account-error" role="alert">
      模型设置尚未同步：{{ accountError }}
      <button @click="$emit('accountSettings')">检查账户与设置</button>
    </p>
    <div ref="pane" class="studio-canvas">
      <h2 v-if="community && !drafts">TagAI 游戏社区</h2>
      <GameStudio v-if="drafts" />
      <p v-else-if="failure" role="alert">
        {{ failure }} <button @click="open(request.tab)">重试</button>
      </p>
      <p v-else-if="loading" role="status">正在载入游戏工作室…</p>
      <section v-else-if="community">
        <button
          v-if="accountId"
          :aria-pressed="mine"
          @click="
            mine = !mine;
            open('community');
          "
        >
          {{ mine ? "查看全部游戏" : "我的发布" }}
        </button>
        <p v-if="!games.length">还没有已发布的游戏。</p>
        <div v-for="game in games" :key="game.id">
          <button @click="gameLink(game.id)">{{ game.title }}</button>
          <button
            v-if="accountId && accountId === game.authorId"
            :disabled="publishing"
            @click="withdraw(game.id)"
          >
            下架
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
