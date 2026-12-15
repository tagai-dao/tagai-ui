import test from 'node:test'
import assert from 'node:assert/strict'
import {decodeFunctionData, encodeAbiParameters, encodeFunctionResult, multicall3Abi} from 'viem'
import {core, multicallAddress, readDrawQuote} from '../src/utils/begbetQuote.mjs'

test('quote includes the gas-priced VRF fee at the same block as the pool and wallet reads',async()=>{
    const wallet='0x237a597be53c5c4c5d2de22bd0408a00760c4650'
    const base=27647879674117400n, fee=96250000000000n
    const client={
        getGasPrice:async()=>50000000n,
        getBlockNumber:async()=>0x83b333en,
        call:async({gasPrice,blockNumber,to,data})=>{
            assert.equal(gasPrice,50000000n)
            assert.equal(blockNumber,0x83b333en)
            assert.equal(to,multicallAddress)
            const {functionName,args:[calls]}=decodeFunctionData({abi:multicall3Abi,data})
            assert.equal(functionName,'aggregate3')
            assert.deepEqual(calls.map(c=>c.target.toLowerCase()),[core.toLowerCase(),core.toLowerCase(),multicallAddress])
            assert.deepEqual(calls.map(c=>c.callData.slice(0,10)),['0x987df4cd','0xd6eb0dbd','0x4d2301cc'])
            assert.equal(calls[2].callData.slice(-40),wallet.slice(2))
            assert.ok(calls.every(c=>!c.allowFailure))
            const amounts=[[base,fee,base+fee],[25n],[100n]]
            return {data:encodeFunctionResult({abi:multicall3Abi,functionName,result:amounts.map(a=>({
                success:true,returnData:encodeAbiParameters(a.map(()=>({type:'uint256'})),a)
            }))})}
        }
    }
    const quote=await readDrawQuote(client,wallet)
    assert.deepEqual(quote,{blockNumber:0x83b333en,gasPrice:50000000n,price:[base,fee,base+fee],minimum:25n,balance:100n})
    await assert.rejects(readDrawQuote({...client,getGasPrice:async()=>0n},wallet),/网络单价/)
})
