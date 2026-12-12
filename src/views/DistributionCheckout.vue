<script setup lang="ts">
import { studioPaymentReturn } from '@/utils/studioPaymentReturn'
import { computed, ref, watch } from 'vue'
import { studioCheckoutIdentity } from '@/utils/studioCheckoutIdentity'
import { useRoute } from 'vue-router'
import { parseUnits, isAddress } from 'viem'
import AuthTwitter from '@/components/login/AuthTwitter.vue'
import { useAccountStore } from '@/stores/web3'
import { usePrivyStore } from '@/stores/privy'

const route = useRoute(), accounts = useAccountStore(), privy = usePrivyStore()
const player = computed(() => accounts.getAccountInfo)
const order = computed(() => String(route.query.order || ''))
const url = computed(() => 'https://play.tagclaw.com/_distribution/pay/' + order.value)
const token = '0x55d398326f99059ff775485246999027b3197955'
const recipient = '0xe28feb30a3d3fad8a980a52ee5455332935be44b'
type Review = { id: string, from: string, amount: string, data: string }
const review = ref<Review>(), busy = ref(false), message = ref('')
watch([order, () => player.value?.ethAddr, () => accounts.sessionVersion, () => accounts.ethConnectAddress], () => { review.value = undefined })
const studio = computed(() => route.path === '/bsc/studio-privy-checkout')
const expected = computed(() => route.query.studioAccount)
const verified = ref(''), checking = ref(false), retry = ref(0)
const matches = computed(() => !studio.value || (!!verified.value && verified.value === expected.value))
const mismatch = computed(() => studio.value && !!verified.value && !matches.value)

watch([studio, expected, order, () => accounts.sessionVersion, () => player.value?.twitterId,
  () => player.value?.accessToken, retry], async (_, __, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  verified.value = ''
  review.value = undefined
  message.value = ''
  checking.value = false
  if (!studio.value) return
  if (typeof expected.value !== 'string' || !/^[1-9][0-9]{0,19}$/.test(expected.value) || !/^[0-9a-f]{32}$/.test(order.value)) {
    message.value = '入口无效，请从 Studio 重新打开原单。'
    return
  }
  const account = player.value
  if (!account?.accessToken) return
  checking.value = true
  try {
    const id = await studioCheckoutIdentity(account.twitterId, account.accessToken)
    if (active) verified.value = id
  } catch (error) {
    if (active) message.value = error instanceof Error ? error.message : '账号核对失败'
  } finally { if (active) checking.value = false }
}, {immediate:true,flush:'sync'})

function rememberOrder() {
  const target = studioPaymentReturn(route.fullPath)
  if (target) sessionStorage.setItem('login-redirect', target)
}
watch([studio, () => player.value?.accessToken], () => {
  if (studio.value && !player.value?.accessToken) rememberOrder()
}, {immediate:true})
async function switchAccount() {
  try { await privy.signOut() }
  catch { message.value = '暂时无法切换账号，请重试。' }
}
watch([matches, () => privy.checkoutWallet?.()?.address], ([same,address]) => {
  if (studio.value && same && address && !review.value && !busy.value) void run(false)
}, {flush:'post'})

async function readReview(switchNetwork: boolean): Promise<Review> {
  const id = order.value, version = accounts.sessionVersion
  if (!matches.value) throw Error('请使用 Studio 当前登录的 TagAI 账号。')
  const wallet = privy.checkoutWallet?.()
  if (!/^[0-9a-f]{32}$/.test(id)) throw Error('请从 TagClaw Studio 打开原支付单。')
  if (!wallet) throw Error('未找到与当前 TagAI 身份匹配的 Privy 内嵌钱包。请使用同一账号登录 Privy 后重试。')
  const provider = await wallet.getEthereumProvider()
  const response = await fetch(url.value + '?format=json', {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'})
  if (!response.ok) throw Error('无法读取原支付单，请返回 Studio 检查订单。')
  const row = await response.json()
  if (row.paid || !row.active) throw Error('订单已支付或不再有效。')
  if (row.order !== id || row.chainId !== 56 || row.token !== token || row.recipient !== recipient ||
      typeof row.amount !== 'string' || !/^\d{1,24}(?:\.\d{1,18})?$/.test(row.amount)) throw Error('订单信息核验失败。')
  const units = parseUnits(row.amount, 18)
  if (units <= 0n) throw Error('金额无效。')
  if (switchNetwork && Number(await provider.request({method:'eth_chainId'})) !== 56) await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x38'}]})
  const chain = await provider.request({method:'eth_chainId'})
  const [from] = await provider.request({method:'eth_accounts'})
  if (Number(chain) !== 56 || !isAddress(from || '') || from.toLowerCase() !== wallet.address.toLowerCase() ||
      !matches.value || accounts.sessionVersion !== version || privy.checkoutWallet?.()?.address.toLowerCase() !== wallet.address.toLowerCase() || order.value !== id) throw Error('付款钱包或网络与 TagAI 账号不匹配，请重新连接。')
  return { id, from, amount:row.amount, data:'0xa9059cbb' + recipient.slice(2).padStart(64,'0') + units.toString(16).padStart(64,'0') + id }
}
async function run(sign: boolean) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    const previous = review.value
    const next = await readReview(!sign)
    const key = 'distribution:privy:' + next.id
    const receipt = (hash:string) => { location.assign(url.value + '#tx=' + hash) }
    const pending = localStorage.getItem(key)
    if (pending) { receipt(pending); return }
    review.value = next
    if (!sign) return
    if (!previous || JSON.stringify(previous) !== JSON.stringify(next)) throw Error('交易信息已变化，请重新核对。')
    await navigator.locks.request(key, {ifAvailable:true}, async lock => {
      if (!lock) throw Error('另一个窗口正在处理此订单。')
      const hash = localStorage.getItem(key)
      if (hash) { receipt(hash); return }
      const fresh = await readReview(false)
      if (JSON.stringify(next) !== JSON.stringify(fresh)) throw Error('请重新核对订单。')
      const wallet = privy.checkoutWallet?.()
      if (!wallet || wallet.address.toLowerCase() !== fresh.from.toLowerCase()) throw Error('付款钱包已变化。')
      const provider = await wallet.getEthereumProvider()
      if (!matches.value || privy.checkoutWallet?.()?.address.toLowerCase() !== fresh.from.toLowerCase() || fresh.id !== order.value)
        throw Error('账号或订单已切换，请重新核对。')
      const tx = await provider.request({method:'eth_sendTransaction', params:[{from:fresh.from,to:token,data:fresh.data,value:'0x0',chainId:'0x38'}]})
      if (!/^0x[0-9a-f]{64}$/i.test(tx)) throw Error('请在钱包中核查交易记录。')
      localStorage.setItem(key,tx)
      receipt(tx)
    })
  } catch (error) { message.value = error instanceof Error ? error.message : '钱包连接失败，请重试。' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="mx-auto max-w-lg p-6 overflow-y-auto h-full">
    <h1 class="text-xl font-bold">社交互动分发 · 交易确认</h1>
    <div v-if="!player?.accessToken" @click.capture="rememberOrder">
      <p v-if="studio">请使用与 TagClaw Studio 相同的 TagAI 账号登录。</p>
      <AuthTwitter />
    </div>
    <template v-else>
      <p class="my-4">TagAI 账号 · {{ player.twitterUsername || player.twitterName || player.twitterId }}</p>
      <p v-if="checking" role="status">正在核对 Studio 登录账号…</p>
      <template v-else-if="mismatch">
        <p>当前浏览器账号与 Studio 登录账号不同，请切换后继续。</p>
        <button class="rounded-lg border px-4 py-2" @click="switchAccount">切换 TagAI 账号</button>
      </template>
      <button v-else-if="!matches" class="rounded-lg border px-4 py-2" @click="retry++">重新核对账号</button>
      <button v-else-if="!review" class="rounded-lg border px-4 py-2" :disabled="busy" @click="run(false)">连接 TagAI 钱包并核对订单</button>
      <template v-else>
        <dl class="space-y-2 mb-5">
          <dt>付款钱包 · Privy</dt><dd class="break-all font-mono">{{ review.from }}</dd>
          <dt>网络</dt><dd>BNB Smart Chain（BSC · 56）</dd>
          <dt>支付金额</dt><dd>{{ review.amount }} USDT</dd>
          <dt>AIPRO 收款地址</dt><dd class="break-all font-mono">{{ recipient }}</dd>
        </dl>
        <button class="rounded-lg border px-4 py-2" :disabled="busy" @click="run(true)">确认并在 Privy 钱包签名付款</button>
      </template>
    </template>
    <p role="status" class="my-4">{{ message }}</p>
  </main>
</template>
