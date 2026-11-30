<script setup lang="ts">
defineProps<{ order: any }>();
const json = (value: any) => JSON.stringify(value, null, 2);
const nativeAmount = (value: string) => {
  try {
    const amount = BigInt(value),
      whole = amount / 10n ** 18n,
      fraction = (amount % 10n ** 18n)
        .toString()
        .padStart(18, "0")
        .replace(/0+$/, "");
    return `${whole}${fraction ? "." + fraction : ""} BNB`;
  } catch {
    return "—";
  }
};
</script>
<template>
  <div class="review-grid">
    <div>
      <small>操作</small><strong>{{ order.plan.action }}</strong>
    </div>
    <div><small>网络</small><strong>BSC · 56</strong></div>
    <div>
      <small>原始支付数量</small
      ><strong
        >{{
          order.payload.review.quote?.amountIn ??
          order.payload.transaction.value
        }}
        <em>raw units</em></strong
      >
    </div>
    <div>
      <small>预计获得 / 最低获得</small
      ><strong
        >{{ order.payload.review.quote?.expectedOut ?? "以模拟为准" }} /
        {{ order.payload.review.quote?.minimumOut ?? "—" }}
        <em>raw units</em></strong
      >
    </div>
    <div>
      <small>滑点</small
      ><strong>{{
        order.payload.review.quote?.slippageBps != null
          ? `${order.payload.review.quote.slippageBps / 100}%`
          : "不适用 / 见预览"
      }}</strong>
    </div>
    <div>
      <small>报价有效期</small
      ><strong>{{
        new Date(order.plan.expiresAt * 1000).toLocaleTimeString()
      }}</strong>
    </div>
  </div>
  <p class="mono">
    发送人 {{ order.from }}<br />目标合约 {{ order.payload.transaction.to }}
  </p>
  <p>链上附带金额：{{ nativeAmount(order.payload.transaction.value) }}</p>
  <p v-if="order.plan.token || order.intent.input?.token" class="mono">
    资产合约 {{ order.plan.token || order.intent.input.token }}
  </p>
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
        fees: order.payload.review.fees,
        gas: order.payload.review.gasCheck,
        authority: order.payload.review.authorityChange,
        wallet: order.preview,
      })
    }}</pre>
  </details>
</template>
