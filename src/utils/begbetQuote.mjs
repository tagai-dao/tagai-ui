import {decodeFunctionResult, encodeFunctionData, multicall3Abi, parseAbi} from 'viem'

export const core = '0x7C9028e6BC41b21343c6CBFE41b59a6eA833aa30'
export const multicallAddress = '0xca11bde05977b3631167028862be2a173976ca11'
const abi = parseAbi([
    'function quoteAcquisitionPrice() view returns (uint256,uint256,uint256)',
    'function weightedBackingTotal() view returns (uint256)',
    'function getEthBalance(address) view returns (uint256)'
])

export async function readDrawQuote(client, wallet) {
    const [blockNumber, gasPrice] = await Promise.all([client.getBlockNumber(), client.getGasPrice()])
    if (gasPrice <= 0n) throw Error('网络单价暂不可用，请刷新报价。')
    const calls = [
        {target:core, functionName:'quoteAcquisitionPrice', args:[]},
        {target:core, functionName:'weightedBackingTotal', args:[]},
        {target:multicallAddress, functionName:'getEthBalance', args:[wallet]}
    ]
    const method = {abi:multicall3Abi, functionName:'aggregate3'}
    const data = encodeFunctionData({...method, args:[calls.map(({target,functionName,args})=>({
        target, allowFailure:false, callData:encodeFunctionData({abi,functionName,args})
    }))]})
    // Core prices randomness using tx.gasprice. viem.multicall omits that field.
    const reply = await client.call({to:multicallAddress, data, blockNumber, gasPrice})
    const rows = decodeFunctionResult({...method, data:reply.data})
    const [price, minimum, balance] = rows.map(({success,returnData},i)=>{
        if (!success) throw Error('合约报价暂不可用。')
        return decodeFunctionResult({abi,functionName:calls[i].functionName,data:returnData})
    })
    return {price, minimum, balance, gasPrice,blockNumber}
}
