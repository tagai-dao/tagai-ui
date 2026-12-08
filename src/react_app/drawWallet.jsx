import React, {useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {PrivyProvider, useWallets} from '@privy-io/react-auth'
import {createWalletClient, custom} from 'viem'
import {bsc} from 'viem/chains'
import {PrivyConfig} from '@/config'

let walletState
let notify
let root
function WalletStatus() {
    const state = useWallets()
    useEffect(() => {
        walletState = state
        if (state.ready) notify?.()
    }, [state.ready, state.wallets])
    return null
}

export async function connectedSigner(address) {
    if (!root) {
        let container = document.getElementById('draw-wallet')
        if (!container) {
            container = document.createElement('div')
            document.body.append(container)
        }
        root = createRoot(container)
        root.render(<PrivyProvider appId={PrivyConfig.appId} clientId={PrivyConfig.clientId}
            config={{defaultChain:bsc, supportedChains:[bsc]}}><WalletStatus/></PrivyProvider>)
    }
    if (!walletState?.ready) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {notify = undefined; reject(Error('钱包连接超时，请返回游戏重新登录后重试。'))}, 20000)
        notify = () => {clearTimeout(timer); notify = undefined; resolve()}
    })
    const wallet = walletState.wallets.find(w => w.address?.toLowerCase() === address)
    if (!wallet) throw Error('请先在 TagAI 登录游戏绑定的钱包，然后重新进入商铺。')
    await wallet.switchChain(56)
    return createWalletClient({chain:bsc, transport:custom(await wallet.getEthereumProvider())})
}
