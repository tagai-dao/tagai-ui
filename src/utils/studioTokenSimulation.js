import { encodeFunctionData, isAddress, zeroAddress } from 'viem'
import { creationFee } from '@/utils/v13/creation-fees'
import { readCreationOptions } from '@/utils/v13/creation-chain'
import { tradePoolConfig } from '@/utils/v14/creation-config'
import { searchPumpSalt } from '@/utils/pumpSaltSearch'
import abi from '@/utils/v19/Pump19.json'

export async function simulate(draft, client, search = searchPumpSalt) {
  if ((await client.getChainId()) !== 56) throw Error('BSC 网络连接异常。')
  const options = await readCreationOptions(client, draft.from, 19)
  const { indexConfig, tick, initialWei, tradeRewardRatioBps } = draft
  const pools = tradePoolConfig(tradeRewardRatioBps, options)
  const assets = indexConfig.constituentAssets
  if (!assets.every((a) => options.assets.some((b) => a.toLowerCase() === b.address.toLowerCase())))
    throw Error('成分资产已不在可选列表，请回 Studio 刷新。')
  const fee = creationFee(options, assets.length + pools.length)
  const salt = await search(
    { pump: options.pump, tokenImplementation: options.tokenImplementation, deployer: draft.from },
    BigInt(crypto.getRandomValues(new BigUint64Array(1))[0]),
  )
  const args = [tick, salt, indexConfig]
  if (pools.length) args.push(pools)
  const { result: token } = await client.simulateContract({
    account: draft.from,
    address: options.pump,
    abi,
    functionName: 'createToken',
    args,
    value: fee + initialWei,
    blockNumber: BigInt(options.sourceBlock),
  })
  if (!isAddress(token) || token === zeroAddress) throw Error('无效的预测代币地址')
  const data = encodeFunctionData({ abi, functionName: 'createToken', args })
  return { fee, block: options.sourceBlock, pump: options.pump, token, salt, data }
}

// Rebuild the exact reviewed call at a fresh block before allowing the Privy dialog.
export async function confirmIssue(draft, reviewed, { client, authorize, reserve, send }) {
  await authorize()
  const fresh = await simulate(draft, client, async () => reviewed.salt)
  for (const key of ['fee', 'token', 'pump', 'data'])
    if (fresh[key] !== reviewed[key]) throw Error('发行参数或费用已变化，请重新核对。')
  await reserve(fresh.token)
  await authorize()
  const { hash } = await send(
    {
      chainId: 56,
      from: draft.from,
      to: fresh.pump,
      data: fresh.data,
      value: fresh.fee + draft.initialWei,
    },
    {
      address: draft.from,
      sponsor: false,
      uiOptions: {
        showWalletUIs: true,
        description: '发行 ' + draft.tick + ' · BSC V19',
        buttonText: '确认发行',
      },
    },
  )
  if (!/^0x[a-f0-9]{64}$/i.test(hash)) throw Error('未收到交易哈希，请检查钱包记录。')
  return hash
}
