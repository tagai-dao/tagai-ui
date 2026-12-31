import {
  decodeAbiParameters, encodeAbiParameters, encodeFunctionData,
  formatEther, getAddress, keccak256, parseAbi, parseAbiParameters, zeroAddress, zeroHash,
} from 'viem'

const aipro = getAddress('0xfa81c13f979f0dff4a40b68c4aba147fa0723333')
const pump = '0x97f35B4631F4FFBF8050B17fAd6579D6F60A289D'
const uniRouter = getAddress('0x1906c1d672b88cd1b9ac7593301ca990f94eae07')
const pcsRouter = '0xd9C500DfF816a1Da21A48A732d3498Bf09dc9AEB'
const manager = '0xa0FfB9c1CE1Fe56963B0321B32E7A0302114058b'
const uniId = '0x76f91d77f19a305f7d87590baf1a12abd7b3ec071550fe4cee45b1f6040835db'
const tokenAbi = parseAbi([
  'function createdTokens(address) view returns (bool)',
  'function listed() view returns (bool)',
  'function listingPending() view returns (bool)',
  'function v4PoolId() view returns (bytes32)',
])
const routerAbi = parseAbi(['function execute(bytes,bytes[],uint256) payable'])
const bundle = parseAbiParameters('bytes,bytes[]')
const payment = parseAbiParameters('address,uint256')
const uniKey = '(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)'
const pcsKey = '(address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters)'

// Only sign a canonical, single BNB input. The router settles native debt and
// TAKE_ALL sends the whole output to the sender. No user-supplied recipient.
export async function validateTokenBuy(client, draft, token, args, fixed, timestamp) {
  const [command, inputs, deadline] = args
  const amount = draft.value
  if (draft.chainId !== 56 || client.chain.id !== 56 || token !== aipro ||
      amount <= 0n || command !== '0x10' || inputs.length !== 1 ||
      deadline <= timestamp || deadline > timestamp + 300n)
    throw Error('代币购买请求无效或已过期。')

  const [created, listed, pending, id] = await client.multicall({
    ...fixed,
    contracts: [
      { address: pump, abi: tokenAbi, functionName: 'createdTokens', args: [token] },
      ...['listed', 'listingPending', 'v4PoolId'].map(functionName => ({ address: token, abi: tokenAbi, functionName })),
    ],
  })
  if (!created || pending || getAddress(draft.to) !== (listed ? pcsRouter : uniRouter))
    throw Error('代币交易池已变化，请重新报价。')
  const key = listed ? pcsKey : uniKey
  const swap = parseAbiParameters('(' + key + ',bool,uint128,uint128,bytes)')
  const [actions, params] = decodeAbiParameters(bundle, inputs[0])
  if (actions !== '0x060c0f' || params.length !== 3) throw Error('不支持的兑换操作。')
  const [[pool, , , minimum]] = decodeAbiParameters(swap, params[0])
  const poolId = keccak256(encodeAbiParameters(parseAbiParameters(key), [pool]))
  if (pool.currency0 !== zeroAddress || pool.currency1 !== aipro || minimum <= 0n ||
      (listed ? id === zeroHash || poolId !== id || pool.poolManager !== manager : poolId !== uniId))
    throw Error('购买池与 AIPRO 官方配置不匹配。')

  const payload = encodeAbiParameters(bundle, ['0x060c0f', [
    encodeAbiParameters(swap, [[pool, true, amount, minimum, '0x']]),
    encodeAbiParameters(payment, [zeroAddress, amount]),
    encodeAbiParameters(payment, [token, minimum]),
  ]])
  const expected = encodeFunctionData({
    abi: routerAbi, functionName: 'execute', args: ['0x10', [payload], deadline],
  })
  if (expected !== draft.data.toLowerCase()) throw Error('购买参数与付款或收款要求不一致。')

  const [[out]] = await client.multicall({
    ...fixed,
    contracts: [{
      address: listed ? '0xd0737C9762912dD34c3271197E362Aa736Df0926' : '0x95C086d7fE28AdD842ee220fef225a777474d781',
      abi: parseAbi(['function quoteExactInputSingle((' + key + ',bool,uint128,bytes)) returns (uint256,uint256)']),
      functionName: 'quoteExactInputSingle', args: [[pool, true, amount, '0x']],
    }],
  })
  if (minimum > out || minimum < out * 99n / 100n) throw Error('最低到账量与最新报价偏差过大，请重新报价。')
  const venue = listed ? 'PancakeSwap Infinity 官方池' : 'Uniswap v4 0.25%'
  return `通过 ${venue} 购买 AIPRO，最低收到 ${formatEther(minimum)} AIPRO`
}
