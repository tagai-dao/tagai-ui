<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { formatEther, parseEther, isAddress, zeroAddress, type Address, type Hash } from 'viem'
import { useChainStore } from '@/stores/chain'
import { useAccountStore } from '@/stores/web3'
import { useModalStore } from '@/stores/common'
import { GlobalModalType } from '@/types'
import { getReadOnlyClient, getPreparedWalletClient } from '@/utils/wallets'

const route = useRoute(), accounts = useAccountStore(), chain = useChainStore(), modal = useModalStore()
const gameAddress = ref('')
async function checkSession() {
  const res = await fetch('https://pokemon.tagai.fun/api/wallet-session', {credentials:'include',cache:'no-store'})
  const session = res.ok ? await res.json() : {}
  gameAddress.value = String(session.wallet || '').toLowerCase()
  if (!gameAddress.value) throw Error('游戏登录已过期，请返回游戏重新登录。')
}
const owner = computed(() => {
  const address = accounts.getAccountInfo?.ethAddr
  return address && isAddress(address) && address.toLowerCase() === gameAddress.value && address.toLowerCase() === String(route.query.wallet).toLowerCase() && chain.activeChainId === 56 ? address as Address : undefined
})
const balance = ref<bigint>(), mode = ref(''), destination = ref(''), amount = ref('')
const message = ref(''), busy = ref(false), hash = ref<Hash>()
type Quote = { from: Address, to: Address, value: bigint, gas: bigint, gasPrice: bigint }
const quote = ref<Quote>()
const client = getReadOnlyClient(56)
async function refresh() {
  const address = owner.value
  if (!address) return
  try {
    const value = await client.getBalance({address})
    if (address === owner.value) balance.value = value
  } catch { message.value = '读取 BNB 余额失败，请重试。' }
}
watch(owner, () => {
  balance.value = undefined
  quote.value = undefined
  hash.value = undefined
  mode.value = ''
  message.value = ''
  void refresh()
}, { immediate: true })
watch([destination, amount], () => { quote.value = undefined })
void checkSession().catch(e => { message.value = e.message })
async function deposit() {
  if (!owner.value) return
  try { await navigator.clipboard.writeText(owner.value); message.value = '收款地址已复制。' }
  catch { message.value = '请手动复制上方完整地址。' }
}
async function prepare() {
  if (busy.value) return
  message.value = ''
  busy.value = true
  try {
    const from = owner.value, to = destination.value.trim()
    if (!from || !isAddress(to) || to.toLowerCase() === zeroAddress) throw Error('请输入有效的 BSC 收款地址。')
    if (!/^\d+(\.\d{1,18})?$/.test(amount.value.trim())) throw Error('请输入有效的 BNB 数量，最多 18 位小数。')
    const value = parseEther(amount.value.trim())
    if (value <= 0n) throw Error('数量必须大于零。')
    const [gas, gasPrice, funds] = await Promise.all([client.estimateGas({account:from,to,value}),client.getGasPrice(),client.getBalance({address:from})])
    if (funds < value + gas * gasPrice) throw Error('BNB 不足以支付转账金额和网络费。')
    if (from !== owner.value) throw Error('账号已切换，请重新确认。')
    quote.value = {from,to,value,gas,gasPrice}
  } catch(e) { message.value = e instanceof Error ? e.message : '估算失败，请重试。' }
  finally { busy.value = false }
}
async function withdraw() {
  const q = quote.value
  if (!q || busy.value || hash.value) return
  busy.value = true
  try {
    await checkSession()
    if (owner.value !== q.from) throw Error('游戏账号已切换，请重新打开钱包。')
    const signer = await getPreparedWalletClient(56)
    const [active] = await signer.getAddresses()
    if (active?.toLowerCase() !== q.from.toLowerCase() || owner.value !== q.from || quote.value !== q)
      throw Error('请选择参赛账号绑定的钱包，并重新核对转账。')
    const tx = await signer.sendTransaction({account:q.from,chain:signer.chain,to:q.to,value:q.value,gas:q.gas,gasPrice:q.gasPrice})
    hash.value = tx
    message.value = '交易已提交，正在等待链上确认。'
    const receipt = await client.waitForTransactionReceipt({hash:tx})
    message.value = receipt.status === 'success' ? 'BNB 已转出。' : '链上交易失败，请核对交易记录。'
    await refresh()
  } catch(e) { message.value = hash.value ? '已提交，请查看链上交易状态。' : e instanceof Error ? e.message : '转账未提交。' }
  finally { quote.value = undefined; busy.value = false }
}
</script>
<template>
  <main class="mx-auto max-w-md space-y-4 p-5">
    <h1 class="text-h3">BNB 钱包</h1>
    <template v-if="owner">
      <p>BSC 主网 · BNB 余额 <strong>{{ balance === undefined ? '加载中…' : formatEther(balance) }}</strong> <button @click="refresh">刷新</button></p>
      <p class="break-all">{{ owner }}</p>
      <div class="flex gap-4">
        <button :disabled="busy" @click="mode='deposit'; message='';quote=undefined">充值 · Deposit</button>
        <button :disabled="busy" @click="mode='withdraw'; message=''">提现 · Withdraw</button>
      </div>
      <section v-if="mode==='deposit'">
        <p>请从转出钱包选择 BNB Smart Chain（BSC），向上方地址发送原生 BNB。到账后可刷新余额。</p>
        <button @click="deposit">复制收款地址</button>
      </section>
      <section v-if="mode==='withdraw'" class="space-y-3">
        <button v-if="accounts.getAccountInfo?.walletType===0" :disabled="busy" @click="modal.setModalVisible(true,GlobalModalType.ChoseWallet)">连接外部钱包</button>
        <form v-if="!hash" class="grid gap-3" @submit.prevent="prepare">
          <label>收款地址 <input v-model="destination" :disabled="busy" required placeholder="0x…" /></label>
          <label>数量（BNB） <input v-model="amount" :disabled="busy" required inputmode="decimal" /></label>
          <button :disabled="busy">核对转账</button>
        </form>
        <div v-if="quote" class="break-all">
          <p>向 {{ quote.to }} 发送 {{ formatEther(quote.value) }} BNB，网络费上限 {{ formatEther(quote.gas * quote.gasPrice) }} BNB。</p>
          <button :disabled="busy" @click="withdraw">确认并使用钱包签名</button>
        </div>
        <a v-if="hash" :href="'https://bscscan.com/tx/'+hash" target="_blank" rel="noopener">查看链上交易</a>
      </section>
    </template>
    <p v-else>请使用与游戏相同的 TagAI 账号并选择 BSC 主网。</p>
    <p role="status">{{ message }}</p>
    <a href="https://pokemon.tagai.fun/">返回游戏首页</a>
  </main>
</template>

<style scoped>
main { padding: 1.25rem; max-width: 30rem; margin: auto; overflow-wrap: anywhere; }
h1 { font-size: 1.5rem; font-weight: 700; }
button, input { border: 1px solid #8e857a; border-radius: .5rem; padding: .55rem .75rem; }
button { font-weight: 600; cursor: pointer; }
button:disabled { opacity: .55; }
label, input { display: block; width: 100%; }
section, form { display: grid; gap: .75rem; }
a { text-decoration: underline; }
</style>
