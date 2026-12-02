<script setup lang="ts">
import { onMounted, ref } from "vue";
function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(
    /^(?:Error: )?(?:Error invoking remote method 'tagclaw:invoke': )?(?:Error: )?/,
    "",
  );
}
const project = ref<{ name: string; version: string; scene: string }>();
async function openEditor() {
  busy.value = true;
  error.value = "";
  try {
    await window.tagclaw.invoke("studio.openEditor");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
const testResult = ref("");
async function testDraft() {
  busy.value = true;
  error.value = "";
  testResult.value = "";
  try {
    testResult.value = await window.tagclaw.invoke("studio.playtest");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
const request = ref(""),
  revision = ref<{ label: string; original: unknown; value: unknown } | null>(
    null,
  );
onMounted(async () => {
  busy.value = true;
  try {
    const state = await window.tagclaw.invoke("studio.state");
    if (state) {
      project.value = state.project;
      revision.value = state.revision;
    }
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
});
async function edit(undo = false) {
  testResult.value = "";
  busy.value = true;
  error.value = "";
  try {
    revision.value = await window.tagclaw.invoke(
      undo ? "studio.undo" : "studio.edit",
      { request: request.value },
    );
    archive.value = "";
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
const error = ref(""),
  archive = ref(""),
  busy = ref(false);
async function run(action: "select" | "caravan" | "export") {
  testResult.value = "";
  busy.value = true;
  error.value = "";
  try {
    const result = await window.tagclaw.invoke("studio." + action);
    if (action !== "export" && result) {
      project.value = result;
      revision.value = null;
      request.value = "";
      archive.value = "";
    } else if (result) archive.value = result;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="section-heading">
    <h2>游戏工作室</h2>
    <button class="primary" :disabled="busy" @click="openEditor">
      打开 AI 游戏 IDE
    </button>
  </div>
  <p>
    在独立编辑器窗口中新建游戏、编辑素材和试玩。首次使用可连接本机 Codex
    或配置模型 API。
  </p>
  <button :disabled="busy" @click="run('select')">选择 Godot 工程</button>
  <p v-if="!project">
    选择 project.godot，生成可在 OhMyGame 中编辑的独立工程副本。
  </p>
  <article v-else class="skill-card">
    <h3>{{ project.name }}</h3>
    <p>{{ project.version }} · {{ project.scene }}</p>
    <label
      >AI 修改指令<textarea
        v-model="request"
        maxlength="2000"
        :placeholder="
          project.scene === 'index.html'
            ? '例如：将各站报价改为 3、8、12、15'
            : '例如：让大木博士的开场拦路对白更亲切'
        "
      ></textarea>
    </label>
    <button :disabled="busy || !request.trim()" @click="edit()">
      生成修改
    </button>
    <button v-if="revision" :disabled="busy" @click="edit(true)">
      撤销上次修改
    </button>
    <p v-if="revision">
      {{ revision.label }} · 原始值 {{ revision.original }} → 当前草稿
      {{ revision.value }}
    </p>
    <button :disabled="busy" @click="testDraft">验证当前草稿</button>
    <p v-if="testResult" role="status">{{ testResult }}</p>
    <button class="primary" :disabled="busy" @click="run('export')">
      {{ busy ? "处理中…" : "导出 OhMyGame 工程" }}
    </button>
  </article>
  <button :disabled="busy" @click="run('caravan')">从商队 Web 模板开始</button>
  <p v-if="archive" role="status">
    已导出 {{ archive }}。将 ZIP 拖入 OhMyGame 的项目页即可导入。
  </p>
  <p v-if="error" role="alert" class="notice">{{ error }}</p>
</template>

<style scoped>
label {
  display: grid;
  gap: 8px;
  margin: 16px 0 10px;
}
textarea {
  width: 100%;
  min-height: 70px;
  resize: vertical;
}
.skill-card button {
  margin: 4px 8px 4px 0;
}
</style>
