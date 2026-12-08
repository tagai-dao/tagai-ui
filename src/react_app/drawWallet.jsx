import React, {useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {PrivyProvider, usePrivy, useWallets} from '@privy-io/react-auth'
import {createWalletClient, custom} from 'viem'
import {customBsc} from '@/utils/privy'
import {PrivyConfig} from '@/config'
import {prepareLoginStorage} from '@/utils/publicSnapshot'

let state, update, root, failure
function WalletStatus() {
    const {ready, authenticated} = usePrivy()
    const {ready:walletsReady, wallets} = useWallets()
    useEffect(() => {
        state = {ready, authenticated, walletsReady, wallets}
        update?.()
    }, [ready, authenticated, walletsReady, wallets])
    return null
}
class WalletBoundary extends React.Component {
    state = {failed:false}
    static getDerivedStateFromError() {return {failed:true}}
    componentDidCatch(error) {
        failure = new Error('钱包初始化失败：'+error.message.slice(0,160))
        update?.()
    }
    render() {return this.state.failed ? null : this.props.children}
}
export async function connectedSigner(address) {
    if (failure) {root.unmount(); root=null; failure=null; state=null}
    if (!root) {
        prepareLoginStorage()
        let container=document.getElementById('draw-wallet')
        if (!container) {container=document.createElement('div'); document.body.append(container)}
        root=createRoot(container)
        root.render(<WalletBoundary><PrivyProvider appId={PrivyConfig.appId} clientId={PrivyConfig.clientId}
            config={{defaultChain:customBsc, supportedChains:[customBsc], customOAuthRedirectUrl:location.origin,
                embeddedWallets:{ethereum:{createOnLogin:'off'}}}}>
            <WalletStatus/>
        </PrivyProvider></WalletBoundary>)
    }
    const wallet=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>finish(null,new Error(state?.ready
            ? '钱包列表未就绪，请重新连接。' : '钱包身份服务未响应，请重新连接。')),25000)
        function finish(value,error) {
            clearTimeout(timer)
            update=undefined
            if (error) reject(error)
            else resolve(value)
        }
        update=()=>{
            if (failure) return finish(null,failure)
            if (!state?.ready) return
            if (!state.authenticated) return finish(null,new Error('TagAI 钱包会话已退出，请登录同一账号后重试。'))
            const match=state.wallets.find(w=>w.address.toLowerCase()===address)
            if (match) return finish(match)
            if (state.walletsReady) finish(null,new Error('当前钱包与游戏账号不匹配，请核对绑定账户。'))
        }
        update()
    })
    await wallet.switchChain(56)
    return createWalletClient({chain:customBsc,transport:custom(await wallet.getEthereumProvider())})
}
