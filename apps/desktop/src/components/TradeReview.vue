<script setup lang="ts">
import { computed } from "vue";
import { transactionReview } from "../../runtime/transaction-review.mjs";
const props = defineProps<{ order: any }>();
const fields = computed(() => transactionReview(props.order));
const json = (value: any) => JSON.stringify(value, null, 2);
</script>
<template>
  <div class="review-grid">
    <div>
      <small>操作</small><strong>{{ order.plan.action }}</strong>
    </div>
    <div v-for="[label, value] in fields" :key="label">
      <small>{{ label }}</small
      ><strong class="review-value">{{ value }}</strong>
    </div>
  </div>
  <p v-if="order.plan.predictedToken" class="mono">
    {{ order.plan.tick }} · 预计发行地址 {{ order.plan.predictedToken }}
  </p>
  <details v-if="order.payload.review.indexConfig" open>
    <summary>发行经济参数与资产配置</summary>
    <pre>{{ json(order.payload.review.indexConfig) }}</pre>
  </details>
  <p v-if="order.payload.rebuildAfterConfirmation" class="notice">
    这是依赖步骤。确认上链后，需重新准备原操作，获取下一步报价。
  </p>
  <details v-if="order.metadata" open>
    <summary>发行资料（确认上链后发布到 TagAI）</summary>
    <pre>{{ json(order.metadata) }}</pre>
  </details>
  <details open>
    <summary>钱包风险、费用和权限变更</summary>
    <pre>{{
      json({
        rawQuote: order.payload.review.quote,
        fees: order.payload.review.fees,
        gas: order.payload.review.gasCheck,
        authority: order.payload.review.authorityChange,
        wallet: order.preview,
      })
    }}</pre>
  </details>
</template>
<style scoped>
.review-value {
  overflow-wrap: anywhere;
}
</style>
