import { decodeFunctionData, formatUnits, getAddress, keccak256, padHex, parseAbi, parseEther, recoverTypedDataAddress, zeroAddress } from 'viem'
import gameCalls from './df-game-calls.json' with { type: 'json' }
import { validateTokenBuy } from './df-token-buy.mjs'

const abi = parseAbi([
  'function df__registerPlayer(string name,address burner)',
  'function df__spawnPlayerBls(bytes proof,uint256[9] signals)',
  'function df__changeBurnerWallet(address newBurner)',
  'function call(bytes32 resource, bytes data) payable',
  'function df__buyJunk(uint256) payable',
  'function df__buySilver(uint256,uint8,uint256,uint256) payable',
  'function df__depositArtifact(uint256,uint256)',
  'function df__withdrawArtifact(uint256,uint256)',
  'function df__createGuild(string) payable',
  'function df__inviteToGuild(address)',
  'function df__acceptInvitation(uint8)',
  'function df__applyToGuild(uint8)',
  'function df__approveApplication(address)',
  'function df__kickMember(address)',
  'function df__transferGuildLeadership(address)',
  'function df__leaveGuild()',
  'function df__disbandGuild()',
  'function df__setMemberRole(address,uint8)',
  'function df__setGrant(uint8)',
])
const assetsAbi = parseAbi([
  'function approve(address spender,uint256 amount)',
  'function mint(uint256 referrer) payable',
  'function stake(uint256 id,address beneficiary)',
  'function withdraw(uint256 id)',
  'function claimExternalRewards() payable',
  'function withdrawPoolsRewards(address[] pools) payable',
  'function buyNextNFT() payable',
  'function buySpecificNFT(uint256) payable',
  'function execute(bytes,bytes[],uint256) payable',
  'function list(uint256,uint256)',
  'function cancel(uint256)',
  'function buy(uint256,uint256,uint256)',
])
const sameAddress = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()

const recordAbi = parseAbi(['function getRecord(bytes32,bytes32[]) view returns(bytes,bytes32,bytes)'])
const nftAbi = parseAbi([
  'function nft() view returns(address)',
  'function market() view returns(address)',
  'function ammVault() view returns(address)',
  'function portalOf(address) view returns(address)',
  'function paymentToken() view returns(address)',
  'function communityToken() view returns(address)',
  'function nativePrice() view returns(uint256)',
  'function quoteNormalNativeFee() view returns(uint256)',
  'function quoteSpecificNativeFee() view returns(uint256)',
  'function tokensPerNFT() view returns(uint256)',
  'function collection() view returns(address)',
  'function active() view returns(bool)',
  'function oldestTokenId() view returns(uint256)',
  'function inInventory(uint256) view returns(bool)',
  'function decimals() view returns(uint8)',
])
const scoreTable = '0x7462646600000000000000000000000044465853746172436f6e666967000000'
const passTable = '0x7462646600000000000000000000000047616d65506173734e46540000000000'
const artifactTable = '0x7462646600000000000000000000000041727469666163744e46540000000000'
const playerTable = '0x74626466000000000000000000000000506c6179657200000000000000000000'
const consentTable = '0x746264660000000000000000000000004275726e6572436f6e73656e74000000'
const burnerTable = '0x746264660000000000000000000000004275726e6572546f506c617965720000'
const tickerTable = '0x746264660000000000000000000000005469636b657200000000000000000000'
const balanceAbi = parseAbi(['function getEthBalance(address) view returns(uint256)'])
const gameEndedAbi = parseAbi(['function df__gameEnded() view returns(bool)'])
const multicallAddress = '0xcA11bde05977b3631167028862bE2a173976CA11'
const multicallHash = '0xd5c15df687b16f2ff992fc8d767b4216323184a2bbc6ee2f9c398c318e770891'

function staticAddress(data, offset = 0) {
  if (typeof data !== 'string' || data.length < 2 + (offset + 20) * 2) return zeroAddress
  return getAddress('0x' + data.slice(2 + offset * 2, 2 + (offset + 20) * 2))
}

function staticUint(data, offset, size) {
  if (typeof data !== 'string' || data.length < 2 + (offset + size) * 2) return 0n
  return BigInt('0x' + data.slice(2 + offset * 2, 2 + (offset + size) * 2))
}

async function readSnapshot(client, { number: blockNumber, timestamp }) {
  const code = await client.getCode({ address: multicallAddress, blockNumber })
  if (!code || keccak256(code) !== multicallHash) throw Error('Multicall3 校验失败。')
  return { blockNumber, timestamp, multicallAddress, allowFailure: false }
}

function worldRecord(world, table, keys = []) {
  return { address: world, abi: recordAbi, functionName: 'getRecord', args: [table, keys] }
}

function multicallAt(snapshot) {
  return {
    blockNumber: snapshot.blockNumber,
    multicallAddress: snapshot.multicallAddress,
    allowFailure: false,
  }
}

async function proxyConsented(client, world, player, burner, block) {
  if (sameAddress(burner, zeroAddress) || sameAddress(burner, player)) return false
  const snapshot = await readSnapshot(client, block)
  const [[consent]] = await client.multicall({
    ...multicallAt(snapshot),
    contracts: [worldRecord(world, consentTable, [padHex(burner)])],
  })
  return sameAddress(staticAddress(consent), player) && staticUint(consent, 20, 8) > snapshot.timestamp
}

// The game signs this with the new, locally stored proxy key. The main wallet
// still confirms the transfer and the World still requires on-chain consent.
async function checkFundingProof(client, draft, timestamp) {
  const { from, to, world, chainId, value, funding } = draft
  const { nonce, expires, signature } = funding ?? {}
  const invalid = Error('首次充值凭证无效或已过期，请从游戏重新发起。')
  if (value !== parseEther('0.01') || ![56, 31337].includes(chainId) || chainId !== client.chain.id ||
      !Number.isSafeInteger(nonce) || nonce < 0 || !Number.isSafeInteger(expires) ||
      BigInt(expires) <= timestamp || BigInt(expires) > timestamp + 300n ||
      !/^0x[0-9a-f]{130}$/i.test(signature ?? '')) throw invalid
  const signer = await recoverTypedDataAddress({
    domain: { name: 'Dark Forest Proxy Funding', version: '1', chainId, verifyingContract: world },
    types: { ProxyFunding: [
      { name: 'player', type: 'address' },
      { name: 'proxy', type: 'address' },
      { name: 'amount', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'expires', type: 'uint256' },
    ] },
    primaryType: 'ProxyFunding',
    message: { player: from, proxy: to, amount: value, nonce: BigInt(nonce), expires: BigInt(expires) },
    signature,
  })
  if (!sameAddress(signer, to) ||
      await client.getTransactionCount({ address: from, blockTag: 'pending' }) !== nonce)
    throw invalid
}

async function validateFunding(client, draft, snapshot) {
  const { from, to, world, value, funding } = draft
  const { blockNumber, timestamp } = snapshot
  const invalid = Error('充值地址不是本局已授权的代理钱包。')
  if ([from, zeroAddress, world].some(address => sameAddress(address, to))) throw invalid
  const code = await client.getCode({ address: to, blockNumber })
  if (code && code !== '0x') throw invalid
  const key = [padHex(to)]
  const balance = address => ({ address: multicallAddress, abi: balanceAbi, functionName: 'getEthBalance', args: [address] })
  const [[profile], [consent], [proxy], [owner], ended, [ticker], mainBalance, proxyBalance] = await client.multicall({
    ...multicallAt(snapshot),
    contracts: [
      worldRecord(world, playerTable, [padHex(from)]),
      worldRecord(world, consentTable, key),
      worldRecord(world, playerTable, key),
      worldRecord(world, burnerTable, key),
      { address: world, abi: gameEndedAbi, functionName: 'df__gameEnded' },
      worldRecord(world, tickerTable),
      balance(from), balance(to),
    ],
  })
  if (profile.length !== 66 || consent.length !== 58 || proxy.length !== 66 || owner.length !== 42 ||
      typeof mainBalance !== 'bigint' || typeof proxyBalance !== 'bigint' || ticker.length !== 52)
    throw Error('无法核对游戏局及钱包余额。')
  if (ended !== false || !ticker.endsWith('00')) throw Error('本局暂停或已经结束，无法给代理充值。')
  if (BigInt(proxy) !== 0n) throw invalid
  const bound = staticUint(profile, 20, 4) !== 0n && sameAddress(staticAddress(profile), to) && sameAddress(owner, from)
  const consented = sameAddress(staticAddress(consent), from) && staticUint(consent, 20, 8) > timestamp
  if (funding !== undefined) {
    if (proxyBalance >= parseEther('0.001') || !sameAddress(owner, zeroAddress)) throw invalid
    await checkFundingProof(client, draft, timestamp)
  } else if (!bound && !(consented && sameAddress(owner, zeroAddress))) {
    throw invalid
  }
  const gasPrice = await client.getGasPrice()
  if (mainBalance < value + 21000n * gasPrice || mainBalance <= value)
    throw Error('主钱包余额不足，请先自行给主钱包充值，并预留手续费。')
  return funding ? '首次为本机代理钱包补充 Gas' : '补充代理钱包 Gas'
}

export async function validateDraft(client, draft) {
  if (draft.funding !== undefined && (draft.data !== '0x' || draft.value <= 0n))
    throw Error('充值凭证仅适用于代理 Gas 转账。')
  const expectedWorld = getAddress(draft.world)
  const block = await client.getBlock()
  const worldCode = await client.getCode({ address: expectedWorld, blockNumber: block.number })
  if (!worldCode || worldCode === '0x') throw Error('当前请求的 Dark Forest 游戏局不存在。')
  if (sameAddress(draft.to, expectedWorld)) {
    const { functionName, args } = decodeFunctionData({ abi, data: draft.data })
    if (functionName === 'call') {
      const operation = gameCalls[args[0]]?.[args[1].slice(0, 10)]
      if (!operation) throw Error('此游戏操作尚未接入 TagAI 签名。')
      return operation
    }
    const paid = {
      df__buyJunk: '购买垃圾额度',
      df__buySilver: '购买银',
      df__createGuild: '创建公会',
    }
    if (Object.hasOwn(paid, functionName)) return paid[functionName]
    if (draft.value !== 0n) throw Error('此操作不应附带原生币。')
    const gameActions = {
      df__depositArtifact: '存入神器', df__withdrawArtifact: '取出神器',
      df__inviteToGuild: '邀请加入公会', df__acceptInvitation: '接受公会邀请',
      df__applyToGuild: '申请加入公会', df__approveApplication: '批准公会申请',
      df__kickMember: '移除公会成员', df__transferGuildLeadership: '移交公会会长',
      df__leaveGuild: '退出公会', df__disbandGuild: '解散公会',
      df__setMemberRole: '调整公会成员角色', df__setGrant: '调整公会权限',
    }
    if (Object.hasOwn(gameActions, functionName)) return gameActions[functionName]
    if (functionName === 'df__registerPlayer') {
      // 主钱包可以把自己写成 burner；已在本局声明同意的代理也可以。
      if (!sameAddress(args[1], draft.from) &&
          !(await proxyConsented(client, expectedWorld, draft.from, args[1], block)))
        throw Error('注册 burner 必须是主钱包，或已同意绑定的代理。')
      return '注册 Dark Forest 玩家'
    }
    if (functionName === 'df__spawnPlayerBls') {
      if (args[0].length !== 1026 || args[1][0] === 0n) throw Error('出生证明格式无效。')
      return '确认 Dark Forest 出生'
    }
    if (functionName === 'df__changeBurnerWallet') {
      if (sameAddress(args[0], draft.from)) return '撤销 Dark Forest 代理'
      if (!(await proxyConsented(client, expectedWorld, draft.from, args[0], block)))
        throw Error('代理尚未同意成为本局 burner。')
      return '绑定 Dark Forest 代理'
    }
    throw Error('此游戏操作尚未接入 TagAI 签名。')
  }

  const snapshot = await readSnapshot(client, block)
  const fixed = multicallAt(snapshot)
  const record = (table, keys = []) => worldRecord(expectedWorld, table, keys)
  if (draft.data === '0x' && draft.value > 0n)
    return validateFunding(client, draft, snapshot)

  const { functionName, args } = decodeFunctionData({ abi: assetsAbi, data: draft.data })
  const [[config], [pass], [artifact]] = await client.multicall({
    ...fixed,
    contracts: [record(scoreTable), record(passTable), record(artifactTable)],
  })
  const [pool, token, community, silver] = config.length === 206
    ? [2, 42, 122, 162].map(offset => getAddress('0x' + config.slice(offset, offset + 40)))
    : []
  const locker = pass.length === 42 ? getAddress(pass) : undefined
  const collection = artifact.length === 42 ? getAddress(artifact) : undefined
  if (functionName === 'execute')
    return validateTokenBuy(client, draft, token, args, fixed, snapshot.timestamp)
  if (functionName === 'claimExternalRewards' && sameAddress(draft.to, pool)) return '领取 Dark Forest 游戏奖励'
  if (functionName === 'withdrawPoolsRewards' && sameAddress(draft.to, community) &&
      args[0].length === 1 && sameAddress(args[0][0], pool)) return '领取 Dark Forest 社区奖励'
  if (sameAddress(draft.to, locker) && draft.value === 0n) {
    if (functionName === 'withdraw') return '取回 Dark Forest NFT'
    if (functionName === 'stake' && sameAddress(args[1], draft.from)) return '质押 Dark Forest NFT'
  }
  if (functionName === 'approve' && draft.value === 0n && sameAddress(draft.to, token) &&
      sameAddress(args[0], silver) && args[1] > 0n) return '授权购银代币'

  const nftCalls = locker && locker !== zeroAddress
    ? [{ address: locker, abi: nftAbi, functionName: 'nft' }]
    : []
  const artifactCalls = collection && collection !== zeroAddress ? [
    { address: collection, abi: nftAbi, functionName: 'market' },
    { address: collection, abi: nftAbi, functionName: 'portalOf', args: [expectedWorld] },
  ] : []
  const calls = [...nftCalls, ...artifactCalls]
  if (!calls.length) throw Error('本局未配置对应的 NFT 或神器合约。')
  const assets = await client.multicall({ ...fixed, contracts: calls })
  const nft = nftCalls.length ? assets[0] : undefined
  const [market, portal] = assets.slice(nftCalls.length)
  if (functionName === 'approve' && draft.value === 0n) {
    if (sameAddress(draft.to, collection) &&
        [portal, market].some(address => address && address !== zeroAddress && sameAddress(address, args[0])))
      return '授权本局神器'
    if (sameAddress(draft.to, nft) && sameAddress(args[0], locker)) return '授权 NFT 质押'
    if (args[1] > 0n) {
      if (sameAddress(draft.to, token) && sameAddress(args[0], nft)) return '授权 NFT 铸造代币'
      if (market && market !== zeroAddress && sameAddress(args[0], market)) {
        const [marketToken] = await client.multicall({ ...fixed, contracts: [
          { address: market, abi: nftAbi, functionName: 'paymentToken' },
        ] })
        if (sameAddress(draft.to, marketToken)) return '授权神器市场付款'
      }
      if (nft && nft !== zeroAddress && sameAddress(draft.to, token)) {
        const [vault] = await client.multicall({ ...fixed, contracts: [
          { address: nft, abi: nftAbi, functionName: 'ammVault' },
        ] })
        if (vault !== zeroAddress && sameAddress(args[0], vault)) {
          const [price, payment, bound] = await client.multicall({ ...fixed, contracts: [
            { address: vault, abi: nftAbi, functionName: 'tokensPerNFT' },
            { address: vault, abi: nftAbi, functionName: 'communityToken' },
            { address: vault, abi: nftAbi, functionName: 'collection' },
          ] })
          if (args[1] === price && sameAddress(token, payment) && sameAddress(bound, nft))
            return '授权本局 NFT 购买代币'
        }
      }
    }
  }
  if (sameAddress(draft.to, market) && draft.value === 0n) {
    const marketLabels = { list: '挂单出售神器', cancel: '撤销神器挂单', buy: '购买神器' }
    if (Object.hasOwn(marketLabels, functionName)) return marketLabels[functionName]
  }
  if (functionName === 'mint' && sameAddress(draft.to, nft) && args[0] === 0n) {
    const [fee] = await client.multicall({ ...fixed, contracts: [
      { address: nft, abi: nftAbi, functionName: 'nativePrice' },
    ] })
    if (draft.value === fee) return '铸造本局 NFT'
  }
  if (['buyNextNFT', 'buySpecificNFT'].includes(functionName) && token && nft && nft !== zeroAddress) {
    const [vault] = await client.multicall({ ...fixed, contracts: [
      { address: nft, abi: nftAbi, functionName: 'ammVault' },
    ] })
    if (vault !== zeroAddress && sameAddress(draft.to, vault)) {
      const specific = functionName === 'buySpecificNFT'
      const [fee, active, bound, payment, price, decimals, stock] = await client.multicall({ ...fixed, contracts: [
        { address: vault, abi: nftAbi, functionName: specific ? 'quoteSpecificNativeFee' : 'quoteNormalNativeFee' },
        { address: vault, abi: nftAbi, functionName: 'active' },
        { address: vault, abi: nftAbi, functionName: 'collection' },
        { address: vault, abi: nftAbi, functionName: 'communityToken' },
        { address: vault, abi: nftAbi, functionName: 'tokensPerNFT' },
        { address: token, abi: nftAbi, functionName: 'decimals' },
        specific
          ? { address: vault, abi: nftAbi, functionName: 'inInventory', args: [args[0]] }
          : { address: vault, abi: nftAbi, functionName: 'oldestTokenId' },
      ] })
      if (!active || !sameAddress(bound, nft) || !sameAddress(payment, token) || !price ||
          !stock || draft.value !== fee || (specific && args[0] === 0n))
        throw Error('NFT 费用或库存已变化，请刷新。')
      const label = specific ? '指定购买 NFT #' + args[0] : '购买队首 NFT（当前 #' + stock + '）'
      return label + '，支付 ' + formatUnits(price, decimals) + ' 枚游戏代币及下方手续费'
    }
  }
  throw Error('该交易目标或操作不属于当前 Dark Forest 游戏局。')
}
