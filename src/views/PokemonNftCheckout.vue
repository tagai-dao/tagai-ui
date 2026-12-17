<script setup lang="ts">
import {computed,ref,shallowRef,watch} from 'vue'
import {useRoute} from 'vue-router'
import {formatEther,isAddress,parseEther,type Address} from 'viem'
import {useAccountStore,EthWalletState} from '@/stores/web3'
import {usePrivyStore} from '@/stores/privy'
import {useChainStore} from '@/stores/chain'
import {useModalStore} from '@/stores/common'
import {GlobalModalType} from '@/types'
import {getWalletClient,getPreparedWalletClient,getReadOnlyClient} from '@/utils/wallets'
import {indexBrokerNftAbi,indexBrokerNftAmmAbi,erc20NutboxAbi} from '@/utils/nutboxNft'
import {aipro as token,quoteShortfall,swapShortfall} from '@/utils/pokemonPool'
import {nativeGameReview} from '@/utils/studioCheckoutIdentity'
const review = nativeGameReview('pokemonMarket')
const amm='0xa6c5dfcd15f1c2b212bb7b911d7c2ead49cebf3c'


const nft='0xe86c2e52a5ebaf4afd18020834d5c771aff59cde'
const accounts=useAccountStore(), chain=useChainStore(), route=useRoute()
const privy=usePrivyStore()
const requested=computed(()=>String(route.query.wallet ?? '').toLowerCase())
const modal=useModalStore()
const external=computed(()=>accounts.getAccountInfo?.walletType===0)
const matches=computed(()=>!!requested.value && accounts.getAccountInfo?.ethAddr?.toLowerCase()===requested.value)
const connected=computed(()=>matches.value && accounts.ethConnectAddress?.toLowerCase()===requested.value &&
  (external.value ? accounts.ethConnectState===EthWalletState.Connected : accounts.getAccountInfo?.walletType===1 && !!privy.viemWalletClient))
const busy=ref(false), message=ref(''), done=ref(false)
type Step={action:'swap'|'approve'|'buy',account:Address,amount:bigint,shortfall?:bigint,fee:bigint,price:bigint,deadline?:bigint}
const step=shallowRef<Step>()
function account():Address {
  const address=accounts.ethConnectAddress as Address
  if(chain.activeChainId!==56 || !connected.value || !isAddress(address || '') || address.toLowerCase()!==requested.value)
    throw Error('请使用参赛的 TagAI 账号与钱包，并切换到 BSC。')
  return address
}
class AlreadyOwnsNft extends Error {}
async function terms(owner:Address) {
  const client=getReadOnlyClient(56)
  const blockNumber=await client.getBlockNumber()
  const [price,fee,count,balance,allowance,owned]=await client.multicall({blockNumber,allowFailure:false,contracts:[
    {address:amm,abi:indexBrokerNftAmmAbi,functionName:'tokensPerNFT'},
    {address:amm,abi:indexBrokerNftAmmAbi,functionName:'quoteNormalNativeFee'},
    {address:amm,abi:indexBrokerNftAmmAbi,functionName:'inventoryCount'},
    {address:token,abi:erc20NutboxAbi,functionName:'balanceOf',args:[owner]},
    {address:token,abi:erc20NutboxAbi,functionName:'allowance',args:[owner,amm]},
    {address:nft,abi:indexBrokerNftAbi,functionName:'balanceOf',args:[owner]},
  ]})
  if(owned>0n) throw new AlreadyOwnsNft('已持有 AIPRO NFT，可以返回游戏参加官方练习赛。')
  if(!count) throw Error('队列暂无 AIPRO NFT，请稍后刷新。')
  if(price!==parseEther('100000')) throw Error('队首价格已变，请前往 Nutbox 核对。')
  return {price,fee,balance,allowance}
}
type Phase = 'swap'|'approve'|'buy'
type Order = {swapped?:boolean, completed?:boolean, pending?:{phase:Phase,hash:`0x${string}`}}
function orderKey(owner:Address) {
  const order=String(route.query.order ?? '')
  if(!/^[a-f0-9-]{36}$/i.test(order)) throw Error('请从游戏重新打开本次购买。')
  return 'pokemon-nft:56:'+owner.toLowerCase()+':'+order
}
function readOrder(owner:Address):Order {
  return JSON.parse(localStorage.getItem(orderKey(owner)) || '{}')
}
function save(owner:Address,order:Order) {
  localStorage.setItem(orderKey(owner),JSON.stringify(order))
}
async function reconcile(owner:Address) {
  const order=readOrder(owner)
  if(order.pending){
    const {phase,hash}=order.pending
    message.value='等待链上确认：'+hash
    const receipt=await getReadOnlyClient(56).waitForTransactionReceipt({hash})
    delete order.pending
    if(receipt.status==='success'){
      if(phase==='swap')order.swapped=true
      if(phase==='buy')order.completed=true
    }
    save(owner,order)
    if(receipt.status!=='success')throw Error('交易未成功，请重新报价。')
  }
  return order
}
async function prepare():Promise<Step> {
  const owner=account(), t=await terms(owner)
  const base={account:owner,price:t.price,fee:t.fee}
  if(readOrder(owner).swapped && t.balance<t.price)throw Error('本单已兑换，请核对钱包余额。')
  if(t.balance>=t.price) return {...base,action:t.allowance<t.price?'approve':'buy',amount:t.price}
  const missing=t.price-t.balance
  const client=getReadOnlyClient(56)
  const {result:[input]}=await client.simulateContract(quoteShortfall(missing))
  const maximum=(input*10050n+9999n)/10000n
  if(await client.getBalance({address:owner})<=maximum+t.fee) throw Error('BNB 不足以支付兑换、队首手续费和 Gas。')
  return {...base,action:'swap',amount:maximum,shortfall:missing,deadline:BigInt(Math.floor(Date.now()/1000)+180)}
}
async function run(sign:boolean) {
  if(busy.value || done.value)return
  busy.value=true
  try {
    const owner=account()
    const signer=getWalletClient()
    if(!signer) throw Error('请连接参赛账号绑定的钱包。')
    const addresses=await signer.getAddresses()
    if(addresses[0]?.toLowerCase()!==owner.toLowerCase() || account()!==owner)
      throw Error('当前签名钱包与参赛账号不匹配，请重新连接 TagAI。')
    let order=await reconcile(owner)
    if(order.completed){done.value=true;message.value='已购买，请返回游戏验证持仓。';return}
    if(!sign){
      const next = await prepare()
      await review?.(false,next.action)
      step.value=next
      message.value=''
      return
    }
    const approvedFee=step.value?.fee
    let maySwap=step.value?.action==='swap'
    while(!done.value){
      const s=step.value
      if(!s || account()!==s.account)throw Error('请刷新报价。')
      const t=await terms(s.account)
      if(account()!==s.account || t.price!==s.price || (approvedFee===undefined || t.fee>approvedFee))throw Error('钱包或价格已变，请刷新报价。')
      if(s.action==='swap'){
        if(!maySwap || order.swapped || t.price-t.balance!==s.shortfall || !s.shortfall || !s.deadline)throw Error('余额已变，请刷新报价。')
        maySwap=false
        const wallet=await getPreparedWalletClient(56)
        const {request}=await getReadOnlyClient(56).simulateContract(swapShortfall(owner,s.shortfall,s.amount,s.deadline))
        if(account()!==owner) throw Error('钱包已切换。')
        await review?.(true,s.action)
        if(account()!==s.account) throw Error('钱包已切换。')
        const hash=await wallet.writeContract(request)
        save(owner,{...order,pending:{phase:'swap',hash}})
        await reconcile(owner)
      } else {
        if(t.balance<t.price || (t.allowance<t.price)!==(s.action==='approve'))throw Error('余额或授权已变，请刷新报价。')
        const client=getReadOnlyClient(56),wallet=await getPreparedWalletClient(56)
        const tx=s.action==='approve'
          ? {address:token,abi:erc20NutboxAbi,functionName:'approve',args:[amm,t.price]}
          : {address:amm,abi:indexBrokerNftAmmAbi,functionName:'buyNextNFT',args:[],value:t.fee}
        const {request}=await client.simulateContract({...tx,account:s.account} as any)
        if(account()!==s.account)throw Error('钱包已切换。')
        await review?.(true,s.action)
        if(account()!==s.account) throw Error('钱包已切换。')
        const hash=await wallet.writeContract(request as any)
        save(owner,{...order,pending:{phase:s.action==='approve'?'approve':'buy',hash}})
        message.value='等待确认：'+hash
        await reconcile(owner)
        if(s.action==='buy'){done.value=true;message.value='已购买。请返回游戏验证持仓。';return}
      }
      message.value='本步已确认，请在钱包中确认下一步。'
      order=readOrder(owner)
      const next = await prepare()
      if (review) {
        await review(false,next.action)
        step.value=next
        return
      }
      step.value=next
    }
  } catch(e){if(e instanceof AlreadyOwnsNft)done.value=true;step.value=undefined;message.value=e instanceof Error?e.message:String(e)}
  finally{busy.value=false}
}
watch(()=>[connected.value, requested.value, chain.activeChainId, accounts.ethWalletType, privy.viemWalletClient],
  ()=>{
    if(connected.value && chain.activeChainId===56) {
      void run(false)
    } else {
      step.value=undefined
      message.value=external.value && matches.value ? '请连接上方参赛地址对应的外部钱包，并选择 BSC。' : '正在恢复参赛账号的钱包，请确认已登录同一 TagAI 账号。'
    }
  },
  {immediate:true})
async function purchase() {
  if(!navigator.locks){message.value='请在支持钱包结账的浏览器打开。';return}
  await navigator.locks.request('checkout:56:'+requested.value,{ifAvailable:true},async lock=>{
    if(lock) await run(true)
    else message.value='本次购买正在另一个窗口处理。'
  })
}
</script>
<template>
  <main class="mx-auto max-w-md space-y-4 p-5">
    <h1 class="text-h3">购买队首 AIPRO NFT</h1><p class="break-all">参赛钱包 {{ requested }}</p>
    <template v-if="step && !done">
      <p>购买 Nutbox 队首 1 枚：{{ formatEther(step.price) }} AIPRO + {{ formatEther(step.fee) }} BNB，Gas 另计。</p>
      <p v-if="step.action==='swap'">Uniswap v4 兑换 {{ formatEther(step.shortfall!) }} AIPRO，最多支付 {{ formatEther(step.amount) }} BNB（含 0.5% 滑点）。加队首手续费合计最多 {{ formatEther(step.amount + step.fee) }} BNB，Gas 另计。</p>
      <button class="rounded bg-gradient-primary px-5 py-3 font-semibold text-white" :disabled="busy" @click="purchase">{{ busy ? '处理中…' : '确认' }}</button>
    </template>
    <button v-if="!done && !busy && !step && message" :disabled="busy" @click="run(false)">获取最新报价</button>
    <p role="status">{{ message || (!step && !done ? '正在连接钱包并获取价格…' : '') }}</p>
    <button v-if="external && matches && !busy && !done" @click="modal.setModalVisible(true, GlobalModalType.ChoseWallet)">{{ connected ? '切换钱包' : '连接已绑定的外部钱包' }}</button>
    <a v-if="!matches" href="https://pokemon.tagai.fun/checkout?reconnect=1">参赛钱包尚未连接？重新连接 TagAI</a>
    <a v-if="done" href="https://pokemon.tagai.fun/game">返回游戏</a>
    <a href="https://nutbox.app/bsc/community/0x67DdB10B8F15a1D87a2237d9b51b97fc00e1FC7F">查看或出售 AIPRO NFT：前往交易页</a>
  </main>
</template>
