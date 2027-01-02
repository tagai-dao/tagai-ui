<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref, watch} from 'vue'
import {bsc} from 'viem/chains'
import {createPublicClient, createWalletClient, custom, fallback, http, decodeEventLog, encodeFunctionData, formatEther, isAddress, parseAbi, type Address, type Hash} from 'viem'
import {core, multicallAddress, readDrawQuote} from '@/utils/begbetQuote.mjs'
const renaiss = '0xf8646a3ca093e97bb404c3b25e675c0394dd5b30'
const abi = parseAbi([
  'function quoteAcquisitionPrice() view returns (uint256,uint256,uint256)',
  'function processAcquisitions(uint256 maxCount) returns (uint256)',
  'function nextSequenceToProcess() view returns (uint64)',
  'function acquisitionMeta(uint256) view returns (uint64,uint64,uint64,uint16,uint16,uint256)',
  'function weightedBackingTotal() view returns (uint256)',
  'function acquire(uint256 maxAcquisitionFee,uint256 minWeightedValue) payable returns (uint256)',
  'function acquisitions(uint256) view returns (address,uint256,uint256,uint256,uint8)',
  'function listings(uint256) view returns (address,address,address,uint256,uint256,uint256,uint256,uint256,uint256,uint64,uint8)',
  'function keepNFT(uint256 listingId)',
  'event AcquisitionRequested(uint256 indexed requestId,address indexed purchaser,uint256 acquisitionFee,uint256 totalWeight)'
])
const quotedGasPrice = ref(0n)
const nft = parseAbi(['function ownerOf(uint256) view returns (address)','function tokenURI(uint256) view returns (string)'])
const rpc = createPublicClient({chain:bsc, transport:fallback(
  ['https://bsc-rpc.publicnode.com','https://bsc-dataseed.bnbchain.org','https://rpc-bsc.48.club']
    .map(url=>http(url,{timeout:4000,retryCount:0})),{retryCount:0})})
import {nativeGameReview, StudioReviewUnavailable} from '@/utils/studioCheckoutIdentity'
const review = nativeGameReview('pokemonDraw')
const authorized = ref(!review)
const params = new URLSearchParams(location.search)
const expected = (params.get('wallet') || '').toLowerCase()
const session = ref(''), balance = ref<bigint>(), quote = ref<readonly [bigint,bigint,bigint]>(), minimum = ref(0n)
const previewPrice = ref<readonly [bigint,bigint,bigint]>()
const displayedPrice = computed(() => quote.value ?? previewPrice.value)
const loading = ref(true)
const owner = computed(() => isAddress(expected) && session.value === expected ? expected as Address : undefined)
const key = 'pokemon:begbet:56:'+core+':'+expected
type Order = {draw:Hash, keep?:Hash}
const order = ref<Order>(), busy = ref(false), message = ref('正在读取钱包与报价…'), done = ref(false)
const card = ref<{collection:Address, id:string, name:string, grade:string, image:string}>()
const gameOrigin = 'https://pokemon.tagai.fun'
const embedded = params.get('embed') === '1' && window.parent !== window
const visible = ref(window.parent === window)
const keepAvailable = ref(false)
const primary = ref<HTMLButtonElement | HTMLAnchorElement>()
const walletPage = '/api/pokemon-draw?' + new URLSearchParams({wallet:expected, returnTo:'game'})
const fromGame = !embedded && params.get('returnTo') === 'game'
let signerWindow: Window | null = null
let returnTimer: number | undefined
const returnHint = ref('')
const returnRequested = ref(false)
function openSigner() {
  if (signerWindow && !signerWindow.closed) {
    signerWindow.focus()
    return
  }
  signerWindow = window.open(walletPage, '_blank')
  if (!signerWindow) message.value = '请允许此页面打开签名窗口，然后再试一次。'
}
function returnToGame() {
  const opener = window.opener
  if (!opener || opener.closed) {
    returnHint.value = '请切换到原来的游戏标签页，在店铺面板点击「返回游戏」。'
    return
  }
  opener.postMessage('pokemon:signer:return', location.origin)
  opener.focus()
  clearTimeout(returnTimer)
  returnTimer = window.setTimeout(() => {
    returnHint.value = '请切换到原来的游戏标签页，在店铺面板点击「返回游戏」。'
  }, 1500)
}
function signerMessage(event: MessageEvent) {
  if (event.origin !== location.origin) return
  if (embedded && signerWindow && event.source === signerWindow && event.data === 'pokemon:signer:return') {
    window.parent.postMessage('pokemon:gacha:close', gameOrigin)
    signerWindow.postMessage('pokemon:signer:returned', location.origin)
  } else if (fromGame && window.opener && event.source === window.opener && event.data === 'pokemon:signer:returned') {
    clearTimeout(returnTimer)
    returnRequested.value = true
    returnHint.value = '已返回店铺。当前操作结束后，本页将自动关闭。'
    if (!busy.value) window.close()
  }
}
watch(busy, active => {
  if (!active && returnRequested.value) window.close()
})
function panelState(event:MessageEvent) {
  if (event.source===window.parent && event.origin===gameOrigin && typeof event.data?.pokemonDrawVisible==='boolean')
    visible.value=event.data.pokemonDrawVisible
}
function handleKey(event:KeyboardEvent) {
  if (!visible.value || event.repeat || event.isComposing || busy.value || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea')) return
  if (event.key.toLowerCase()==='s') {
    event.preventDefault()
    primary.value?.click()
  } else if (embedded && event.key==='Escape') {
    window.parent.postMessage('pokemon:gacha:close',gameOrigin)
  }
}
let mounted = true
let accountRevision = 0
const accountChangedMessage = 'TagAI 账号已变化，请返回游戏重新打开商铺。'
function storageChanged(event: StorageEvent) {
  if (!review || (event.key !== null && event.key !== 'accountInfo')) return
  accountRevision++
  previewPrice.value=undefined
  quote.value=undefined
  balance.value=undefined
  authorized.value=false
  session.value=''
  walletConnected.value=false
  message.value=accountChangedMessage
}
onUnmounted(()=>{
  mounted=false
  clearTimeout(returnTimer)
  window.removeEventListener('message',signerMessage)
  window.removeEventListener('message',panelState)
  window.removeEventListener('keydown',handleKey)
  window.removeEventListener('storage',storageChanged)
})
function save(value:Order) { order.value=value; localStorage.setItem(key,JSON.stringify(value)) }
async function identify() {
  if (!isAddress(expected)) throw Error('请返回游戏，以同一个 TagAI 账号重新进入商铺。')
  if (review) {
    authorized.value=false
    session.value=''
    const revision=accountRevision
    await review(false)
    if (!mounted || revision!==accountRevision) throw Error(accountChangedMessage)
    authorized.value=true
    session.value=expected
    return
  }
  const r=await fetch('https://pokemon.tagai.fun/api/wallet-session',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(10000)})
  session.value=r.ok ? String((await r.json()).wallet).toLowerCase() : ''
  if (session.value!==expected) throw Error('请返回游戏，以同一个 TagAI 账号重新进入商铺。')
}
async function loadQuote() {
  const revision=accountRevision
  const result = await readDrawQuote(rpc, expected as Address)
  if (!mounted || revision!==accountRevision || !owner.value) throw Error(accountChangedMessage)
  balance.value=result.balance
  minimum.value=result.minimum
  quotedGasPrice.value=result.gasPrice
  quote.value=result.price
}
async function refresh() {
  await identify()
  await loadQuote()
}
const walletConnected = ref(false)
async function resolveSigner(address: Address) {
  const injected = (window as any).ethereum
  let signer
  const addresses = injected && await injected.request({method:'eth_accounts'}).catch(()=>[])
  if (Array.isArray(addresses) && addresses.some(a=>String(a).toLowerCase()===address)) {
    await injected.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x38'}]})
    signer=createWalletClient({chain:bsc,transport:custom(injected)})
  } else {
    signer=await (await import('@/react_app/drawWallet.jsx')).connectedSigner(address)
  }
  const addressesOnSigner = await signer.getAddresses()
  if (!addressesOnSigner.some(a=>a.toLowerCase()===address) || await signer.getChainId()!==56)
    throw Error('钱包账户或网络与游戏不匹配。')
  return signer
}
async function connectWallet() {
  if (busy.value) return
  busy.value=true
  message.value='正在连接绑定钱包…'
  try {
    await identify()
    if (!owner.value) throw Error('游戏钱包未绑定。')
    const address=owner.value
    await resolveSigner(address)
    if (!mounted || owner.value!==address) throw Error(accountChangedMessage)
    walletConnected.value=true
    message.value='已连接绑定钱包 · BNB Smart Chain'
  } catch (error) {
    walletConnected.value=false
    message.value=error instanceof Error ? error.message : '钱包连接失败，可重试。'
  } finally {busy.value=false}
}
async function send(data:Hash,value:bigint, fixedGasPrice?:bigint) {
  if (!review || !authorized.value || !owner.value) await identify()
  const address=owner.value
  if (!address || !mounted || !visible.value) throw Error('请选择游戏账号绑定的钱包，并切换到 BSC。')
  const signer=await resolveSigner(address)
  const price=fixedGasPrice ?? await rpc.getGasPrice()
  const tx={account:address,to:core,data,value,gasPrice:price,type:'legacy' as const}
  const [estimate,funds]=await Promise.all([rpc.estimateGas(tx),rpc.getBalance({address})])
  const gas=(estimate*120n+99n)/100n
  if(funds < value+gas*price) throw Error('BNB 不足以支付抽取金额和网络费。')
  // The hosted review can outlive a wallet or network change. Check the
  // actual signer again after the ticket rotation, just before dispatch.
  const account = review ? localStorage.getItem('accountInfo') : null
  if (review) authorized.value=false
  try {
    if (owner.value!==address || !mounted || !visible.value) throw Error(accountChangedMessage)
    if (review) await review(true)
    const chainId=await signer.getChainId()
    const addresses=await signer.getAddresses()
    if (chainId!==56 || !addresses.some(a=>a.toLowerCase()===address))
      throw Error('钱包或网络已切换，请重新核对。')
    if (!mounted || !visible.value || owner.value!==address ||
        (review && account!==localStorage.getItem('accountInfo'))) throw Error(accountChangedMessage)
    authorized.value=true
  } catch (error) {
    walletConnected.value=false
    if (review) session.value=''
    throw error
  }
  return signer.sendTransaction({...tx,gas,chain:signer.chain})
}
async function describe(collection:Address,id:bigint) {
  const isCard=collection.toLowerCase()===renaiss
  const details={collection,id:id.toString(),name:isCard?'Renaiss 收藏卡':'bStocks 代币包',grade:'',image:''}
  card.value=details
  try {
    let meta
    if(isCard) {
      const response=await fetch('https://pokemon.tagai.fun/api/gacha/card?id=0x'+id.toString(16),{signal:AbortSignal.timeout(6000)})
      if(response.ok) meta=await response.json()
    } else {
      const uri=await rpc.readContract({address:collection,abi:nft,functionName:'tokenURI',args:[id]})
      if(uri.startsWith('data:application/json;base64,')) meta=JSON.parse(atob(uri.split(',')[1]!))
    }
    if(meta) card.value={...details,name:String(meta.name||details.name),grade:String(meta.grade||''),image:/^https:\/\//.test(meta.image)?meta.image:''}
  } catch { /* Collection and token ID remain available from the contract. */ }
}
const processAvailable = ref(false)
async function settle(o:Order, processQueue=false, keep=false) {
  message.value='等待抽取交易确认…'
  const receipt=await rpc.waitForTransactionReceipt({hash:o.draw})
  if(receipt.status!=='success') {localStorage.removeItem(key);order.value=undefined;throw Error('抽取交易未成功，可重新获取报价。')}
  let request:bigint|undefined
  for(const log of receipt.logs.filter(l=>l.address.toLowerCase()===core.toLowerCase())) {
    try {
      const event=decodeEventLog({abi,eventName:'AcquisitionRequested',data:log.data,topics:log.topics})
      if(event.args.purchaser.toLowerCase()===expected) request=event.args.requestId
    } catch { /* Other protocol events may share this receipt. */ }
  }
  if(request===undefined) throw Error('未找到该钱包的抽取请求，请核对交易。')
  for(let attempt=0;mounted && attempt<90;attempt++) {
    const blockNumber = await rpc.getBlockNumber({cacheTime:0})
    const [buyer,,,listing,status]=await rpc.readContract({blockNumber,address:core,abi,functionName:'acquisitions',args:[request]})
    if(buyer.toLowerCase()!==expected) throw Error('请求与钱包不匹配。')
    if(status===3 || status===4){done.value=true;message.value='请求已结束，请到 BegBet Portfolio 核对退款。';return}
    if(status!==2 || listing===0n){
      if(status===5 || status===6){
        const [meta,head]=await rpc.multicall({multicallAddress,blockNumber,allowFailure:false,contracts:[
          {address:core,abi,functionName:'acquisitionMeta',args:[request]},
          {address:core,abi,functionName:'nextSequenceToProcess'}
        ]})
        if(meta[0]===head && (attempt>=12 || processQueue)){
          if(!processQueue){processAvailable.value=true;message.value='随机数已就绪，等待自动分配。也可签名处理队列，只支付网络费。';return}
          processQueue=false;processAvailable.value=false
          const hash=await send(encodeFunctionData({abi,functionName:'processAcquisitions',args:[1n]}),0n)
          await rpc.waitForTransactionReceipt({hash})
        }
      }
      message.value='抽取中 · 等待 Chainlink 随机数与链上分配'
      await new Promise(r=>setTimeout(r,2500));continue
    }
    const [collection,,purchaser,id]=await rpc.readContract({blockNumber,address:core,abi,functionName:'listings',args:[listing]})
    await describe(collection,id)
    const holder=async()=>(await rpc.readContract({address:collection,abi:nft,functionName:'ownerOf',args:[id]})).toLowerCase()
    if(await holder()!==expected){
      if(purchaser.toLowerCase()!==expected) throw Error('请在 BegBet 核对该资产的结算状态。')
      if(!o.keep){
        keepAvailable.value=true
        if (!keep) {message.value='已揭晓。选择保留后，在钱包确认领取的网络费。';return}
        message.value='请在钱包确认保留此资产…'
        o={...o,keep:await send(encodeFunctionData({abi,functionName:'keepNFT',args:[listing]}),0n)}
        save(o)
      }
      const kept=await rpc.waitForTransactionReceipt({hash:o.keep!})
      if(kept.status!=='success'){save({draw:o.draw});throw Error('领取未成功，可继续领取，无需再次支付抽卡费。')}
      if(await holder()!==expected) throw Error('已提交领取，等待所有权确认。')
    }
    done.value=true;message.value='已领取到你的钱包';return
  }
  message.value='请求仍在处理中，可稍后继续查看。'
}
async function play(processQueue=false, keep=false) {
  if(busy.value)return
  busy.value=true
  try {
    await navigator.locks.request(key,{ifAvailable:true},async lock=>{
      if(!lock)throw Error('另一窗口正在处理本次抽取。')
      const stored=localStorage.getItem(key)
      if(!stored && order.value) throw Error('这笔订单已在其他页面处理，请重新进入柜台。')
      if(stored)order.value=JSON.parse(stored)
      if(!order.value){
        const accepted=quote.value
        await refresh()
        if(!owner.value)throw Error('请连接游戏账号对应的 TagAI 钱包。')
        if(!accepted || accepted[2]!==quote.value![2])throw Error('报价已更新，请核对后再次确认。')
        message.value='请在绑定钱包中确认本次抽取…'
        const draw=await send(encodeFunctionData({abi,functionName:'acquire',args:[quote.value![0],minimum.value]}),accepted[2],quotedGasPrice.value)
        save({draw})
      } else {
        await identify()
        if(!owner.value)throw Error('请连接游戏账号对应的 TagAI 钱包。')
      }
      await settle(order.value!,processQueue,keep)
    })
  } catch(e){message.value=e instanceof Error?e.message.split('\n')[0]!:'连接失败，请重试。'}
  finally {
    busy.value=false
    const address=owner.value
    if (address) rpc.getBalance({address}).then(v=>{
      if (mounted && owner.value===address) balance.value=v
    }).catch(()=>{})
  }
}
// An upstream outage may still allow a public price and balance lookup.
// Do not restore orders, grant wallet access or populate the trade quote.
async function previewDuringOutage(revision:number) {
  const saved=localStorage.getItem('accountInfo')
  const account=JSON.parse(saved || 'null')
  if (!isAddress(expected) || account?.ethAddr?.toLowerCase()!==expected) return
  const result=await readDrawQuote(rpc,expected)
  if (!mounted || revision!==accountRevision || saved!==localStorage.getItem('accountInfo')) return
  previewPrice.value=result.price
  balance.value=result.balance
  message.value='仅显示链上报价与余额。游戏授权服务暂不可用，请稍后刷新。'
}
async function init() {
  const revision=accountRevision
  const wasBusy=busy.value
  busy.value=true
  loading.value=true
  quote.value=undefined
  previewPrice.value=undefined
  balance.value=undefined
  try{
    await identify()
    const saved=localStorage.getItem(key)
    order.value=saved?JSON.parse(saved):undefined
    await loadQuote()
    message.value=order.value?'有一笔抽取可继续查看。':'准备就绪。'
  }
  catch(e){
    if (!mounted || revision!==accountRevision) return
    if(review && !authorized.value){
      const detail = e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? e.message.split('\n')[0]! : ''
      message.value = detail || '当前游戏授权无效，请返回游戏重试。'
      if (e instanceof StudioReviewUnavailable) {
        try { await previewDuringOutage(revision) }
        catch { /* Keep the authorization error when public RPC is unavailable. */ }
      }
    } else {
      message.value = '请核对游戏登录与网络后刷新。'
    }
  } finally { loading.value=false; busy.value=wasBusy }
}
onMounted(()=>{
  window.addEventListener('message',signerMessage)
  window.addEventListener('keydown',handleKey)
  if (review) window.addEventListener('storage',storageChanged)
  if (embedded) {
    window.addEventListener('message',panelState)
    window.parent.postMessage('pokemon:gacha:ready',gameOrigin)
  }
  void init().then(() => {
    if (fromGame && owner.value) void connectWallet()
  })
})
async function reset() {
  if (busy.value) return
  busy.value=true
  try {
    await navigator.locks.request(key,async()=>{
      const stored=localStorage.getItem(key)
      if (stored && JSON.parse(stored).draw===order.value?.draw) localStorage.removeItem(key)
      keepAvailable.value=false
      processAvailable.value=false
      order.value=undefined
      done.value=false
      card.value=undefined
      await init()
    })
  } catch {message.value='订单暂时无法读取，请返回后重试。'}
  finally {busy.value=false}
}
</script>
<template>
<main class="gacha"><h1>Pokemon NFT Gacha</h1><div class="panels">
<section aria-label="卡牌揭晓"><h2>{{ card ? '抽取结果' : '卡牌揭晓' }}</h2>
<article v-if="card"><img v-if="card.image" :src="card.image" alt="本次抽取的资产"><h3>{{card.name}}</h3><p>{{card.grade}}</p><small>Token #{{card.id}}</small></article>
<p v-else>每抽一件，可能获得宝可梦卡、其他 Renaiss 收藏卡或 bStocks 代币包。</p>
<p v-if="!order">本次价格 <b>{{displayedPrice ? formatEther(displayedPrice[2])+' BNB' : loading ? '读取中…' : '暂不可用'}}</b> <span v-if="displayedPrice">（含随机数费用 {{formatEther(displayedPrice[1])}} BNB）</span> · 网络费另计</p>
<p v-if="!order && displayedPrice && balance!==undefined && balance<displayedPrice[2]">本次抽取还差 {{formatEther(displayedPrice[2]-balance)}} BNB，另需支付网络费。</p>
<p role="status">{{message}}</p>
<template v-if="authorized">
<button v-if="embedded" ref="primary" @click="openSigner">打开钱包签名页 · S</button>
<button v-else-if="!order && !walletConnected" ref="primary" :disabled="busy || !owner" @click="connectWallet">{{busy ? '连接中…' : '连接绑定钱包 · S'}}</button>
<button v-else-if="!done" ref="primary" :disabled="busy || !owner || (!order && !quote)" @click="play(processAvailable,keepAvailable)">
{{ busy?'处理中…':processAvailable?'处理分配（网络费）':keepAvailable?'保留到钱包':order?'查看本次抽取':'签名并抽取' }} · S</button>
<button v-else ref="primary" @click="reset">完成 · S</button></template></section>
<aside><h2>我的钱包</h2><strong>{{ balance===undefined ? (loading ? '读取中…' : '暂不可用') : formatEther(balance)+' BNB' }}</strong>

<button :disabled="busy" @click="init">刷新</button>
<button v-if="fromGame" @click="returnToGame">返回游戏</button><p v-if="returnHint" role="status">{{returnHint}}</p></aside></div></main>
</template>
<style scoped>
.gacha{max-width:860px;margin:auto;padding:24px;color:#263a4a;font-family:system-ui}.gacha h1,.gacha h2,.gacha h3{font-weight:800}.gacha h1{font-size:1.6rem;margin:0 0 16px}.panels{display:grid;grid-template-columns:3fr 2fr;gap:12px;align-items:start}.panels>*{min-width:0;background:#fff9df;border:3px solid #405361;border-radius:12px;padding:16px;box-shadow:0 4px #243441}.gacha p,.gacha button,.gacha a{margin-top:12px}.gacha small,.gacha strong,.gacha a{display:block;overflow-wrap:anywhere}.gacha button{padding:8px 14px;border:2px solid #334555;border-radius:6px;background:#ffcf54}.gacha a{width:fit-content;padding:8px 14px;border:2px solid #334555;border-radius:6px;background:#ffcf54;color:inherit;text-decoration:none}.gacha button:disabled{opacity:.55}.gacha img{display:block;max-height:28dvh;max-width:100%;margin:8px auto;object-fit:contain}.seeking:before{content:'◓';display:inline-block;margin-right:6px;animation:spin 1.2s infinite linear}@keyframes spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.seeking:before{animation:none}}@media(max-width:520px){.gacha{padding:10px}.panels{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:6px}.panels>*{padding:8px}}
</style>
