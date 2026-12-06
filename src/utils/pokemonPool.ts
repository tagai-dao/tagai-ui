import {encodeAbiParameters, parseAbiParameters, parseAbi, zeroAddress, type Address} from 'viem'

export const aipro = '0xfa81c13f979f0dff4a40b68c4aba147fa0723333'
const key = [zeroAddress, aipro, 2500, 25, zeroAddress] as const
const keyType = '(address,address,uint24,int24,address)'
const quoter = parseAbi(['function quoteExactOutputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns (uint256,uint256)'])
const router = parseAbi(['function execute(bytes commands,bytes[] inputs,uint256 deadline) payable'])

export function quoteShortfall(amount: bigint) {
  return {
    address: '0x95c086d7fe28add842ee220fef225a777474d781',
    abi: quoter, functionName: 'quoteExactOutputSingle',
    args: [[key, true, amount, '0x']],
  } as const
}

export function swapShortfall(account: Address, amount: bigint, maximum: bigint, deadline: bigint) {
  const swap = encodeAbiParameters(parseAbiParameters('('+keyType+',bool,uint128,uint128,bytes)'), [[key,true,amount,maximum,'0x']])
  const settle = encodeAbiParameters(parseAbiParameters('address,uint256'), [zeroAddress,maximum])
  const take = encodeAbiParameters(parseAbiParameters('address,uint256'), [aipro,amount])
  // V4 exact-output-single, settle all native debt, take all output.
  const v4 = encodeAbiParameters(parseAbiParameters('bytes,bytes[]'), ['0x080c0f',[swap,settle,take]])
  const refund = encodeAbiParameters(parseAbiParameters('address,address,uint256'), [zeroAddress,account,0n])
  return {
    address: '0x1906c1d672b88cd1b9ac7593301ca990f94eae07',
    abi: router, functionName: 'execute', args: ['0x1004',[v4,refund],deadline],
    account, value: maximum,
  } as const
}
