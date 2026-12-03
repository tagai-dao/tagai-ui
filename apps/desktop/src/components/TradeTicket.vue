<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { humanUnits } from "../../runtime/transaction-review.mjs";
const props = defineProps<{
  seed: { id: number; token: string };
  account?: string;
  wallet?: string;
  grant?: string;
  busy: boolean;
}>();
const emit = defineEmits<{
  login: [];
  connect: [];
  grant: [];
  preview: [
    value: {
      token: string;
      side: string;
      amountDecimal: string;
      slippageBps: number;
    },
  ];
}>();
const token = ref(""),
  side = ref("buy"),
  amount = ref(""),
  slippage = ref("2");
watch(
  () => props.seed,
  (seed) => {
    token.value = seed.token;
    amount.value = "";
    side.value = "buy";
    slippage.value = "2";
  },
  { immediate: true },
);
watch(side, () => {
  amount.value = "";
});
const validToken = computed(
  () =>
    /^0x[0-9a-f]{40}$/i.test(token.value.trim()) &&
    !/^0x0{40}$/i.test(token.value.trim()),
);
const validAmount = computed(
  () =>
    /^\d+(?:\.\d+)?$/.test(amount.value) &&
    /[1-9]/.test(amount.value) &&
    amount.value.length <= 340,
);
const bps = computed(() => {
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(slippage.value)) return -1;
  const [whole, frac = ""] = slippage.value.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
});
const ready = computed(
  () =>
    !!props.wallet &&
    !!props.account &&
    props.grant?.toLowerCase() === props.wallet.toLowerCase(),
);
const price = ref<{
    value: string;
    block: number;
    type: string;
    reference?: string;
  } | null>(null),
  priceError = ref(""),
  checking = ref(false);
let generation = 0;
watch(
  token,
  () => {
    generation++;
    price.value = null;
    priceError.value = "";
    checking.value = false;
  },
  { flush: "sync" },
);
async function checkPrice() {
  if (checking.value || !validToken.value) return;
  const request = ++generation,
    selected = token.value.trim().toLowerCase();
  price.value = null;
  priceError.value = "";
  checking.value = true;
  try {
    const data = await window.tagclaw.invoke("protocol.query", {
      command: "price",
      input: { token: selected },
    });
    if (request !== generation) return;
    if (
      data.chainId !== 56 ||
      data.token?.toLowerCase() !== selected ||
      !Number.isSafeInteger(data.blockNumber) ||
      !/^\d+(\.\d+)?$/.test(data.priceInBnb) ||
      ![
        "spot-not-execution",
        "effective-buy-price-including-fees-not-spot",
      ].includes(data.quoteType)
    )
      throw new Error("未获取到此代币有效的 BSC 报价");
    price.value = {
      value: data.priceInBnb,
      block: data.blockNumber,
      type: data.quoteType,
      reference: data.referenceAmount,
    };
  } catch (e: any) {
    if (request === generation) priceError.value = e.message;
  } finally {
    if (request === generation) checking.value = false;
  }
}
function submit() {
  if (
    props.busy ||
    !ready.value ||
    !validToken.value ||
    !validAmount.value ||
    bps.value < 0 ||
    bps.value > 5000
  )
    return;
  emit("preview", {
    token: token.value.trim(),
    side: side.value,
    amountDecimal: amount.value,
    slippageBps: bps.value,
  });
}
</script>
<template>
  <form
    aria-label="BNB Chain 交易单"
    class="trade-ticket"
    @submit.prevent="submit"
  >
    <h3>BNB Chain 交易单</h3>
    <p>准备单次买卖，无需模型 API Key。预览不会签名或发交易。</p>
    <label
      >代币合约地址<input
        v-model.trim="token"
        autocomplete="off"
        spellcheck="false"
        placeholder="0x…（完整 BSC 地址）"
    /></label>
    <small v-if="token && !validToken"
      >请输入非零的完整 BSC 合约地址，不使用同名代币猜测地址。</small
    >
    <button
      type="button"
      @click="checkPrice"
      :disabled="!validToken || checking"
    >
      {{ checking ? "正在读取链上价格…" : "查询链上参考价" }}
    </button>
    <p v-if="price" role="status">
      {{ price.value }} BNB / 代币 · 区块 {{ price.block }} ·
      {{
        price.type === "spot-not-execution"
          ? "现货参考价"
          : "买入参考均价（含费用与价格影响，参考输入 " +
            humanUnits(price.reference, { decimals: 18, symbol: "BNB" }) +
            "）"
      }}。不是本单的执行报价。
    </p>
    <p v-if="priceError" role="alert">{{ priceError }}</p>
    <div class="trade-fields">
      <label
        >交易方向<select v-model="side">
          <option value="buy">用 BNB 买入</option>
          <option value="sell">卖出代币换 BNB</option>
        </select></label
      >
      <label
        >{{ side === "buy" ? "支付数量（BNB）" : "卖出数量（代币）"
        }}<input
          v-model.trim="amount"
          inputmode="decimal"
          autocomplete="off"
          placeholder="输入数量"
      /></label>
      <label
        >滑点上限（%）<input v-model.trim="slippage" inputmode="decimal"
      /></label>
    </div>
    <small v-if="amount && !validAmount"
      >请输入大于零的十进制数量，不使用科学计数法。</small
    >
    <small v-if="bps < 0 || bps > 5000"
      >滑点须为 0 至 50%，最多两位小数。</small
    >
    <p class="caption">默认滑点为 2%；卖出按报价区块读取的代币精度换算。</p>
    <button
      v-if="!account"
      type="button"
      :disabled="busy"
      @click="emit('login')"
    >
      登录 TagAI 以准备交易
    </button>
    <button
      v-else-if="!wallet"
      type="button"
      :disabled="busy"
      @click="emit('connect')"
    >
      连接交易钱包
    </button>
    <button
      v-else-if="!ready"
      type="button"
      :disabled="busy"
      @click="emit('grant')"
    >
      授权当前钱包用于 Agent 交易
    </button>
    <button
      v-else
      class="primary"
      type="submit"
      :disabled="busy || !validToken || !validAmount || bps < 0 || bps > 5000"
    >
      生成交易预览
    </button>
    <p v-if="wallet" class="caption mono">交易钱包：{{ wallet }}</p>
  </form>
</template>
<style scoped>
.trade-ticket {
  padding: 1rem;
  border: 1px solid var(--line);
  border-radius: 12px;
  margin: 1rem 0;
  background: var(--card);
}
.trade-ticket label {
  display: grid;
  gap: 0.35rem;
  margin: 0.5rem 0;
}
.trade-ticket input {
  min-width: 0;
}
.trade-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 0.65rem;
}
.trade-ticket small {
  color: var(--text);
}
.trade-ticket p {
  overflow-wrap: anywhere;
}
</style>
