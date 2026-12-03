<script setup lang="ts">
import { computed, ref, watch } from "vue";
const props = defineProps<{ accountId?: string; refresh: number }>();
defineEmits<{ login: [] }>();
const snapshot = ref<any>(null),
  retry = ref(0),
  error = ref(""),
  loading = ref(false);
const indexed = computed(() => {
  const covered = new Set(
    (snapshot.value?.core?.assets || []).map((a: any) => a.key),
  );
  return (snapshot.value?.assets || []).filter(
    (a: any) => !covered.has(String(a.key).toLowerCase()),
  );
});
watch(
  () => [props.accountId, props.refresh, retry.value],
  (_, __, cleanup) => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    cleanup(() => {
      active = false;
      clearTimeout(timer);
    });
    snapshot.value = null;
    error.value = "";
    loading.value = !!props.accountId;
    if (!props.accountId) return;
    const id = props.accountId;
    async function load(attempt: number) {
      try {
        const data = await window.tagclaw.invoke("desktop.assets");
        if (!active || data.id !== id) return;
        snapshot.value = data;
        if ((data.state === "pending" || data.refreshing) && attempt < 5)
          timer = setTimeout(() => void load(attempt + 1), 4000);
      } catch (e: any) {
        if (active) {
          snapshot.value = null;
          error.value = e.message;
        }
      } finally {
        if (active) loading.value = false;
      }
    }
    void load(0);
  },
  { immediate: true },
);
</script>
<template>
  <section aria-label="TagAI 账户资产">
    <h3>TagAI 主账号资产</h3>
    <button v-if="!accountId" @click="$emit('login')">
      登录 TagAI 查看资产
    </button>
    <p v-if="loading" role="status">正在读取 TagAI 资产…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button
      v-if="
        !loading &&
        (error ||
          snapshot?.coreUnavailable ||
          snapshot?.state === 'unavailable' ||
          snapshot?.state === 'pending')
      "
      @click="retry++"
    >
      仅重试 TagAI 资产
    </button>
    <template v-if="snapshot"
      ><p class="mono">{{ snapshot.address || "尚未绑定 BSC 地址" }}</p>
      <template v-if="snapshot.core">
        <h4>基础资产 · BSC 链上直读</h4>
        <p class="caption">
          BSC 区块 {{ snapshot.core.block }} · 仅含 BNB、USDT 和 WBNB。
        </p>
        <table class="balance-table" aria-label="TagAI 基础资产">
          <thead>
            <tr>
              <th>资产</th>
              <th>数量</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in snapshot.core.assets" :key="a.key">
              <td>
                {{ a.symbol
                }}<small class="mono">{{
                  a.key === "native" ? "BNB Chain" : a.key
                }}</small>
              </td>
              <td>{{ a.amount }}</td>
            </tr>
          </tbody>
        </table>
      </template>
      <p v-if="snapshot.coreUnavailable">
        基础资产链上查询暂不可用；未确认的余额不按零处理。
      </p>
      <h4 v-if="snapshot.address">TagAI 社区资产快照</h4>
      <p v-if="snapshot.state === 'pending'">
        正在生成社区资产快照，这部分余额尚未知。
      </p>
      <p v-if="snapshot.state === 'unavailable'">
        最新社区快照不可用；此区域如有余额，来自上次成功读取。
      </p>
      <p v-if="snapshot.block" class="caption">
        BSC 区块 {{ snapshot.block }} · BNB 与 TagAI
        已跟踪的社区代币，不含未跟踪代币和 DeFi 仓位。
      </p>
      <table class="balance-table" v-if="indexed.length">
        <thead>
          <tr>
            <th>资产</th>
            <th>数量</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in indexed" :key="a.key">
            <td>
              {{ a.symbol
              }}<small class="mono">{{
                a.key === "native" ? "BNB Chain" : a.key
              }}</small>
            </td>
            <td>{{ a.amount }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else-if="snapshot.state === 'ready'">
        本次快照未发现其他已跟踪资产。
      </p>
    </template>
  </section>
</template>
