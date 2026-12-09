<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from 'vue'
import {bsc} from 'viem/chains'
import {createPublicClient, createWalletClient, custom, fallback, http, decodeEventLog, encodeFunctionData, formatEther, formatUnits, isAddress, parseAbi, type Address, type Hash} from 'viem'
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
const params = new URLSearchParams(location.search)
const expected = (params.get('wallet') || '').toLowerCase()
const session = ref(''), balance = ref<bigint>(), quote = ref<readonly [bigint,bigint,bigint]>(), minimum = ref(0n)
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
function returnToGame() {
  if (history.length > 1) history.back()
  else location.assign(gameOrigin)
}
function panelState(event:MessageEvent) {
  if (event.source===window.parent && event.origin===gameOrigin && typeof event.data?.pokemonDrawVisible==='boolean')
    visible.value=event.data.pokemonDrawVisible
}
function handleKey(event:KeyboardEvent) {
  if (!visible.value || event.repeat || event.isComposing || busy.value || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [data-pack-panel]')) return
  if (event.key.toLowerCase()==='s') {
    event.preventDefault()
    primary.value?.click()
  } else if (embedded && event.key==='Escape') {
    window.parent.postMessage('pokemon:gacha:close',gameOrigin)
  }
}
let mounted = true
onUnmounted(()=>{
  mounted=false
  window.removeEventListener('message',panelState)
  window.removeEventListener('keydown',handleKey)
})
function save(value:Order) { order.value=value; localStorage.setItem(key,JSON.stringify(value)) }
async function identify() {
  const r=await fetch('https://pokemon.tagai.fun/api/wallet-session',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(10000)})
  session.value=r.ok ? String((await r.json()).wallet).toLowerCase() : ''
  if (!isAddress(expected) || session.value!==expected) throw Error('请返回游戏，以同一个 TagAI 账号重新进入商铺。')
}
async function refresh() {
  await identify()
  const result = await readDrawQuote(rpc, expected as Address)
  balance.value=result.balance
  minimum.value=result.minimum
  quotedGasPrice.value=result.gasPrice
  quote.value=result.price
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
    await resolveSigner(owner.value)
    walletConnected.value=true
    message.value='已连接绑定钱包 · BNB Smart Chain'
  } catch (error) {
    walletConnected.value=false
    message.value=error instanceof Error ? error.message : '钱包连接失败，可重试。'
  } finally {busy.value=false}
}
async function send(data:Hash,value:bigint, fixedGasPrice?:bigint) {
  await identify()
  const address=owner.value
  if (!address || !mounted || !visible.value) throw Error('请选择游戏账号绑定的钱包，并切换到 BSC。')
  const signer=await resolveSigner(address)
  const price=fixedGasPrice ?? await rpc.getGasPrice()
  const tx={account:address,to:core,data,value,gasPrice:price,type:'legacy' as const}
  const [estimate,funds]=await Promise.all([rpc.estimateGas(tx),rpc.getBalance({address})])
  const gas=(estimate*120n+99n)/100n
  if(funds < value+gas*price) throw Error('BNB 不足以支付抽取金额和网络费。')
  if(!(await signer.getAddresses()).some(a=>a.toLowerCase()===address) || owner.value!==address || await signer.getChainId()!==56 || !mounted || !visible.value) throw Error('钱包或网络已切换，请重新核对。')
  return signer.sendTransaction({...tx,gas,chain:signer.chain})
}
// BegBet's BSC deployment paired with the configured acquisition contract.
const wrapper = '0xb3b9Ff5508dC59887A1d543548D72EfE2C808f30'
const packAbi = parseAbi(['function contentsUI(uint256) view returns (address[],uint256[])','function ownerOf(uint256) view returns (address)','function isUnwrappable(uint256) view returns (bool)','function unwrap(uint256)'])
const erc20 = parseAbi(['function symbol() view returns (string)','function decimals() view returns (uint8)'])
const packId = ref('')
const preview = ref<{id:string, assets:string[]}>()
const unwrapHash = ref<Hash>()
const unwrapped = ref(false)
const ownedPacks = ref<string[]>([])
const packStatus = ref('')
async function loadPacks() {
  try {
    await identify()
    const account = owner.value!
    const response = await fetch('/api/pokemon-pack-list?account='+account,{cache:'no-store'})
    if (!response.ok) throw Error()
    const ids:string[] = await response.json()
    const blockNumber = await rpc.getBlockNumber({cacheTime:0})
    const listings = ids.length ? await rpc.multicall({multicallAddress,blockNumber,allowFailure:true,contracts:ids.map(id=>({address:core,abi,functionName:'listings' as const,args:[BigInt(id)] as const}))}) : []
    const candidates = [...new Set(listings.flatMap(r=>r.status==='success' && r.result[0].toLowerCase()===wrapper.toLowerCase()?[r.result[3]]:[]))]
    const holders = candidates.length ? await rpc.multicall({multicallAddress,blockNumber,allowFailure:true,contracts:candidates.map(id=>({address:wrapper,abi:packAbi,functionName:'ownerOf' as const,args:[id] as const}))}) : []
    ownedPacks.value=candidates.filter((_,i)=>holders[i]?.result?.toLowerCase()===account).map(String)
    packStatus.value=ownedPacks.value.length?'':'抽奖记录中暂未找到可领取的包，也可以输入 Token ID 查看。'
  } catch {packStatus.value='暂时无法读取持有列表，可刷新或输入 Token ID。'}
}
async function checkPack(confirm = false) {
  if (busy.value || embedded) return
  busy.value = true
  const previous = preview.value
  preview.value = undefined
  try {
    await identify()
    const account = owner.value
    if (!account || !/^\d{1,78}$/.test(packId.value)) throw Error('请输入包装 NFT 的十进制 Token ID。')
    const id = BigInt(packId.value)
    if (id >= 2n**256n) throw Error('Token ID 超出范围。')
    const blockNumber = await rpc.getBlockNumber({cacheTime:0})
    const base = {address:wrapper, abi:packAbi, args:[id]} as const
    const [holder,ready,[tokens,amounts]] = await rpc.multicall({multicallAddress,blockNumber,allowFailure:false,contracts:[
      {...base,functionName:'ownerOf'}, {...base,functionName:'isUnwrappable'}, {...base,functionName:'contentsUI'}]})
    if (holder.toLowerCase() !== account) throw Error('此 NFT 当前不在游戏绑定的钱包中。')
    if (!ready) throw Error('合约暂未开放此包解包，请稍后重试。')
    if (!tokens.length || tokens.length !== amounts.length) throw Error('无法确认包装内容。')
    const symbols = await rpc.multicall({multicallAddress,blockNumber,allowFailure:false,contracts:tokens.map(address=>({address,abi:erc20,functionName:'symbol' as const}))})
    const decimals = await rpc.multicall({multicallAddress,blockNumber,allowFailure:false,contracts:tokens.map(address=>({address,abi:erc20,functionName:'decimals' as const}))})
    const assets = tokens.map((token,i)=>formatUnits(amounts[i]!,decimals[i]!)+' '+symbols[i]+' · '+token)
    if (!confirm || previous?.id !== id.toString() || JSON.stringify(previous.assets)!==JSON.stringify(assets)) {
      preview.value={id:id.toString(),assets}
      message.value='请核对包装内容。解包会销毁 NFT，将所列代币转入同一钱包。'
      return
    }
    const signer = await resolveSigner(account)
    await identify()
    if(owner.value!==account || !mounted || !visible.value) throw Error('请重新核对当前账号。')
    const {request} = await rpc.simulateContract({address:wrapper,abi:packAbi,functionName:'unwrap',args:[id],account})
    unwrapHash.value = await signer.writeContract({...request,chain:bsc,account})
    message.value='解包已提交，正在等待链上确认。'
    const receipt = await rpc.waitForTransactionReceipt({hash:unwrapHash.value!})
    if(receipt.status!=='success') throw Error('解包交易未成功。')
    unwrapped.value=true
    void loadPacks()
    message.value='解包成功。请在 TagAI 的 bStocks 页面选择对应资产并确认卖出。'
  } catch(e) {message.value=e instanceof Error?e.message.split('\n')[0]!:'查询或解包失败。'}
  finally {busy.value=false}
}
async function describe(collection:Address,id:bigint) {
  const isCard=collection.toLowerCase()===renaiss
  const details={collection,id:id.toString(),name:isCard?'Renaiss 收藏卡':'bStocks 代币包',grade:'',image:''}
  card.value=details
  if(collection.toLowerCase()===wrapper.toLowerCase()) packId.value=id.toString()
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
      await identify()
      if(!owner.value)throw Error('请连接游戏账号对应的 TagAI 钱包。')
      const stored=localStorage.getItem(key)
      if(!stored && order.value) throw Error('这笔订单已在其他页面处理，请重新进入柜台。')
      if(stored)order.value=JSON.parse(stored)
      if(!order.value){
        const accepted=quote.value
        await refresh()
        if(!accepted || accepted[2]!==quote.value![2])throw Error('报价已更新，请核对后再次确认。')
        message.value='请在绑定钱包中确认本次抽取…'
        const draw=await send(encodeFunctionData({abi,functionName:'acquire',args:[quote.value![0],minimum.value]}),accepted[2],quotedGasPrice.value)
        save({draw})
      }
      await settle(order.value!,processQueue,keep)
    })
  } catch(e){message.value=e instanceof Error?e.message.split('\n')[0]!:'连接失败，请重试。'}
  finally {busy.value=false;if(owner.value)rpc.getBalance({address:owner.value}).then(v=>balance.value=v).catch(()=>{})}
}
async function init() {
  try{const saved=localStorage.getItem(key);order.value=saved?JSON.parse(saved):undefined;await refresh();message.value=order.value?'有一笔抽取可继续查看。':'准备就绪。'}
  catch{message.value='请核对游戏登录与网络后刷新。'}
}
onMounted(()=>{
  window.addEventListener('keydown',handleKey)
  if (embedded) {
    window.addEventListener('message',panelState)
    window.parent.postMessage('pokemon:gacha:ready',gameOrigin)
  }
  if (!embedded) void loadPacks()
  void init().then(() => {
    if (fromGame && params.get('panel')!=='packs' && owner.value) void connectWallet()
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
<main class="gacha"><h1>Pokemon NFT Gacha</h1><a v-if="embedded" :href="walletPage+'&panel=packs'" target="_top">解包已持有的 bStocks 包</a><section v-if="!embedded" data-pack-panel><h3>bStocks 奖品解包</h3>
<p v-if="packStatus">{{packStatus}}</p><button v-for="id in ownedPacks" :key="id" :disabled="busy" @click="packId=id;unwrapped=false;unwrapHash=undefined;checkPack()">解包 #{{id}}</button>
<button :disabled="busy" @click="loadPacks">刷新持有列表</button><label>包装 NFT 的 Token ID<input v-model.trim="packId" :disabled="busy" inputmode="numeric" @input="preview=undefined;unwrapped=false;unwrapHash=undefined"></label>
<button :disabled="busy || !owner || !packId" @click="checkPack()">查看包装内容</button>
<ul v-if="preview"><li v-for="asset in preview.assets" :key="asset">{{asset}}</li></ul>
<button v-if="preview" :disabled="busy" @click="checkPack(true)">确认销毁包装并领取代币</button>
<a v-if="unwrapHash" :href="'https://bscscan.com/tx/'+unwrapHash" target="_blank" rel="noopener">查看解包交易</a>
<a href="https://tagai.fun/bsc?tab=bstocks" target="_blank" rel="noopener">{{unwrapped?'去 TagAI 卖出 bStocks':'打开 TagAI bStocks'}}</a>
</section><div class="panels">
<section aria-label="卡牌揭晓"><h2>{{ card ? '抽取结果' : '卡牌揭晓' }}</h2>
<article v-if="card"><img v-if="card.image" :src="card.image" alt="本次抽取的资产"><h3>{{card.name}}</h3><p>{{card.grade}}</p><small>Token #{{card.id}}</small></article>
<p v-else>每抽一件，可能获得宝可梦卡、其他 Renaiss 收藏卡或 bStocks 代币包。</p>
<p v-if="!order">本次价格 <b>{{quote ? formatEther(quote[2])+' BNB' : '读取中…'}}</b> <span v-if="quote">（含随机数费用 {{formatEther(quote[1])}} BNB）</span> · 网络费另计</p>
<p role="status">{{message}}</p>
<a v-if="embedded" ref="primary" :href="walletPage" target="_top">在当前标签页连接钱包 · S</a>
<button v-else-if="!order && !walletConnected" ref="primary" :disabled="busy || !owner" @click="connectWallet">{{busy ? '连接中…' : '连接绑定钱包 · S'}}</button>
<button v-else-if="!done" ref="primary" :disabled="busy || !owner || (!order && !quote)" @click="play(processAvailable,keepAvailable)">
{{ busy?'处理中…':processAvailable?'处理分配（网络费）':keepAvailable?'保留到钱包':order?'查看本次抽取':'签名并抽取' }} · S</button>
<button v-else ref="primary" @click="reset">完成 · S</button></section>
<aside><h2>我的钱包</h2><strong>{{ balance===undefined?'—':formatEther(balance) }} BNB</strong>

<button :disabled="busy" @click="init">刷新</button>
<button v-if="fromGame" :disabled="busy" @click="returnToGame">返回游戏</button></aside></div></main>
</template>
<style scoped>
.gacha{max-width:860px;margin:auto;padding:24px;color:#263a4a;font-family:system-ui}.gacha h1,.gacha h2,.gacha h3{font-weight:800}.gacha h1{font-size:1.6rem;margin:0 0 16px}.panels{display:grid;grid-template-columns:3fr 2fr;gap:12px;align-items:start}.panels>*{min-width:0;background:#fff9df;border:3px solid #405361;border-radius:12px;padding:16px;box-shadow:0 4px #243441}.gacha p,.gacha button,.gacha a{margin-top:12px}.gacha small,.gacha strong,.gacha a{display:block;overflow-wrap:anywhere}.gacha button{padding:8px 14px;border:2px solid #334555;border-radius:6px;background:#ffcf54}.gacha a{width:fit-content;padding:8px 14px;border:2px solid #334555;border-radius:6px;background:#ffcf54;color:inherit;text-decoration:none}.gacha button:disabled{opacity:.55}.gacha img{display:block;max-height:28dvh;max-width:100%;margin:8px auto;object-fit:contain}.seeking:before{content:'◓';display:inline-block;margin-right:6px;animation:spin 1.2s infinite linear}@keyframes spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){.seeking:before{animation:none}}@media(max-width:520px){.gacha{padding:10px}.panels{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:6px}.panels>*{padding:8px}}
</style>
