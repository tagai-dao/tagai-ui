import { computed } from "vue";
import { useAccountStore } from "@/stores/web3";
import emptyProfile from '@/assets/icons/icon-default-avatar-v2.png'
import { twitterRefreshAccessToken, getVPOP, needLogin,
    getNewMessageCount, getMessages as gm, readAllMessage,
    bondEth, requestWalletBinding
 } from '@/apis/api'
import { MAX_OP, MAX_VP, OP_RECOVER_DAY, VP_RECOVER_DAY, WETH } from '@/config'
import errCode from "@/errCode";
import { formatDate } from '@/utils/helper'
import { useModalStore, useStateStore } from "@/stores/common";
import { GlobalModalType } from "@/types";
import { aggregate } from '@makerdao/multicall'
import { isAddress, zeroAddress } from "viem";
import { usePrivyStore } from "@/stores/privy";
import { signMessage } from "@/utils/wallets";
import { handleErrorTip } from "@/utils/notify";
import { getTokenOnchainInfo } from "@/utils/pump";
import { useChainStore } from "@/stores/chain";
import { getChainDeployment } from "@/config/chains";
import { calculateWalletUsd } from '@/utils/walletValue.mjs'
import { useAgentIdAvatar } from '@/composables/useAgentIdAvatar'

export enum AccountAuthType {
    TWITTER,
    ETH,
    STEEM,
    IPSHARE
  }

// Layout and WalletView can both observe provider/account readiness at nearly
// the same time. Share one binding operation so they cannot submit twice.
let bondEthAddressInFlight: Promise<boolean> | null = null

export const useAccount = () => {
    const accountMismatch = computed(() => {
        const accStore = useAccountStore()
        if (!accStore.ethConnectAddress) {
            return false
        }
        return accStore.getAccountInfo?.ethAddr != accStore.ethConnectAddress
    })

    const agentProfile = useAgentIdAvatar(computed(() => useAccountStore().getAccountInfo?.ethAddr))
    const profile = computed(() => {
        const account = useAccountStore().getAccountInfo
        return agentProfile.value || account?.profile?.replace('normal', '200x200')
    })


    const bondEthAddress = async (): Promise<boolean> => {
        if (bondEthAddressInFlight) return bondEthAddressInFlight

        bondEthAddressInFlight = (async () => {
          try {
            const accStore = useAccountStore()
            const privyStore = usePrivyStore()
            const accInfo = accStore.getAccountInfo;
            const session = accStore.sessionVersion;
            if (!accStore.isSessionCurrent(session)) return false;

            // Privy publishes the embedded-wallet provider asynchronously. The
            // caller will retry when it becomes available.
            if (!accInfo?.twitterId || !privyStore.ethersProvider) return false

            await privyStore.initWallet()
            if (!accStore.isSessionCurrent(session)) return false;

            accStore.setAccount({
              ...accInfo,
              walletType: 1
            })

            const address = accStore.ethConnectAddress;
            const isCurrentWallet = () => accStore.isSessionCurrent(session) &&
              accStore.getAccountInfo?.twitterId === accInfo.twitterId && accStore.ethConnectAddress === address;
            const { nonce, message } = await requestWalletBinding(address, accInfo.twitterId);
            if (!isCurrentWallet()) return false;

            const signature = await signMessage(message);
            if (!isCurrentWallet()) return false;
            if (!signature) throw new Error('Wallet binding requires a signature');

            await bondEth(address, accInfo.twitterId, signature, nonce);
            if (!isCurrentWallet()) return false;

            accStore.setAccount({
              ...accInfo,
              ethAddr: address,
              walletType: 1
            })
            return true
          } catch (error) {
            handleErrorTip(error)
            return false
          } finally {
            bondEthAddressInFlight = null
          }
        })()

        return bondEthAddressInFlight
      }

    const replaceEmptyProfile = (e: any) => {
        e.target.src = emptyProfile
    }

    const gotoTwitter = () => {
        window.open('https://x.com/' + useAccountStore().getAccountInfo?.twitterUsername, '__blank')
    }

    const refreshToken = async () => {
        const acc = useAccountStore().getAccountInfo;
        const session = useAccountStore().sessionVersion;
        if (acc?.twitterId) {
            const token: any = await twitterRefreshAccessToken(acc.twitterId)
            if (!useAccountStore().isSessionCurrent(session)) return false;
            useAccountStore().setAccount({
                ...acc,
                ...token
            })
            return token;
        }else {
            return false
        }
    }

    const updateVPOP = async () => {
        const session = useAccountStore().sessionVersion;
        if (!useAccountStore().isSessionCurrent(session)) return;
        const account = useAccountStore().getAccountInfo
        if (account && account.twitterId) {
            try {
                const vpop: any = await getVPOP(account.twitterId)
                if (!useAccountStore().isSessionCurrent(session)) return;
                useAccountStore().setAccount({
                    ...account,
                    ...vpop
                })
            } catch (e: any) {
                if (e === errCode.InvalidAccessToken) {
                    logout()
                }
                throw e
            }
        }else if (account) {
            logout();
        }
    }

    const updateUnreadMessageCount = async () => {
        const account = useAccountStore().getAccountInfo
        if (account?.twitterId) {
            getNewMessageCount(account.twitterId, account.lastReadMessageTime).then((count: any) => {
                useAccountStore().unreadMessageCount = count ?? 0;
            }).catch((e: any) => {
                if (e === errCode.InvalidAccessToken) {
                    logout()
                }
            })
        } else {
            logout();
        }
    }

    const getMessages = async () => {
        const account = useAccountStore().getAccountInfo
        if (account?.twitterId) {
            gm(account.twitterId).then((messages: any) => {
                useAccountStore().socialMessages = messages;
            }).catch((e: any) => {
                if (e === errCode.InvalidAccessToken) {
                    logout()
                }
            })
        } else {
            logout();
        }
    }

    const setMessageReaded = async () => {
        const session = useAccountStore().sessionVersion;
        const account = useAccountStore().getAccountInfo
        if (account?.twitterId) {
            readAllMessage(account.twitterId).then((messages: any) => {
                if (!useAccountStore().isSessionCurrent(session)) return;
                useAccountStore().setAccount({
                    ...account,
                    lastReadMessageTime: formatDate()
                })
            }).catch((e: any) => {
                if (e === errCode.InvalidAccessToken) {
                    logout()
                }
            })
        }
    }

    const vp = computed(() => {
        const vpInfo = useAccountStore().getAccountInfo
        if (!vpInfo) return 0;
        if ((!vpInfo.vp && vpInfo.vp !== 0) || !vpInfo.lastUpdateVpStamp) return vpInfo.vp ?? 0;
        let vp = (vpInfo.vp! + (Date.now() - vpInfo.lastUpdateVpStamp!) * MAX_VP / (86400000 * VP_RECOVER_DAY))
        return vp > MAX_VP ? MAX_VP : vp
    })

    const op = computed(() => {
        const opInfo = useAccountStore().getAccountInfo
        if (!opInfo) return 0;
        if ((!opInfo.op && opInfo.op !== 0) || !opInfo.lastUpdateOpStamp) return opInfo.op ?? 0;
        let op = (opInfo.op! + (Date.now() - opInfo.lastUpdateOpStamp!) * MAX_OP / (86400000 * OP_RECOVER_DAY))
        return op > MAX_OP ? MAX_OP : op
    })

    const updateUserVpLocal = (vpConsume: number) => {
        if (vpConsume == 0) return true;
        const account = useAccountStore().getAccountInfo;
        if (!account) return false;
        if (vp.value >= vpConsume) {
            useAccountStore().setAccount({
                ...account,
                vp: account.vp! - vpConsume
            })
            return true
        }
        return false;
    }

    const updateUserOPLocal = (opConsume: number) => {
        if (opConsume == 0) return;
        const account = useAccountStore().getAccountInfo;
        if (!account) return false;
        if (op.value >= opConsume) {
            useAccountStore().setAccount({
                ...account,
                op: account.op! - opConsume
            })
            return true;
        }
        return false;
    }

    const addBackVp = (vpConsume: number) => {
        if (vpConsume == 0) return;
        const account = useAccountStore().getAccountInfo;
        if (!account) return;
        useAccountStore().setAccount({
            ...account,
            vp: account.vp! + vpConsume
        })
    }

    const addBackOp = (opConsume: number) => {
        if (opConsume == 0) return;
        const account = useAccountStore().getAccountInfo;
        if (!account) return;
        useAccountStore().setAccount({
            ...account,
            op: account.op! + opConsume
        })
    }

    const checkLogin = async () => {
        const accStore = useAccountStore();
        const acc = accStore.getAccountInfo;
        if (acc && acc.accessToken && acc.twitterId) {
            try {
                // await needLogin(acc.twitterId)
                return true;
            } catch (error) {
                if (error === errCode.InvalidAccessToken) {
                    logout()
                    useModalStore().setModalVisible(true, GlobalModalType.Login);
                    return;
                }
                throw error;
            }
        }else {
            useModalStore().setModalVisible(true, GlobalModalType.Login);
        }
    }

    const checkoutAccessToken = async () => {
        const accStore = useAccountStore();
        const acc = accStore.getAccountInfo;
        if (acc && acc.accessToken && acc.twitterId) {
            return acc.accessToken
        }else {
            // need auth again
            logout();
            return false
        }
    }

    const checkAccount = async (accountType: AccountAuthType) => {
        switch (accountType) {
            case AccountAuthType.TWITTER:
                await checkLogin()
                break;
            case AccountAuthType.ETH: {
                if (isAddress(useAccountStore().getAccountInfo?.ethAddr ?? '')) {
                    return true
                }else {
                    useModalStore().setModalVisible(true, GlobalModalType.BondEth);
                }
            }
            case AccountAuthType.STEEM:
                if (useAccountStore().getAccountInfo?.steemId) {
                    return true
                }else {
                    useModalStore().setModalVisible(true, GlobalModalType.Register);
                }
                break;
            case AccountAuthType.IPSHARE:
                if (useAccountStore().ipshare) {
                    return true
                }else {
                    useModalStore().setModalVisible(true, GlobalModalType.CreateIPShare);
                }
                break;
        }
    }

    const updateBalance = () => {
        if (isAddress(useAccountStore().getAccountInfo?.ethAddr ?? '')) {
            const ethAddr = useAccountStore().getAccountInfo?.ethAddr;
            const deployment = getChainDeployment(useChainStore().activeChainId)
            const coinPurse = deployment.contracts.coinPurse
            const isZero = !coinPurse || coinPurse === zeroAddress

            // 原生币余额：走当前链 multicall
            const calls: any[] = [{
                call: [
                    'getEthBalance(address)(uint256)',
                    ethAddr
                ],
                returns: [['ethBalance', (val: any) => val / 10 ** 18]]
            }]

            // CoinPurse 仅在已部署的链上查询（目前仅 BSC）
            if (!isZero) {
                calls.push({
                    target: coinPurse,
                    call: [
                        'userBalances(address)(uint256)',
                        ethAddr
                    ],
                    returns: [['socialBalance', (val: any) => val / 10 ** 18]]
                }, {
                    target: coinPurse,
                    call: [
                        'userLimits(address,address)(uint256,uint256)',
                        ethAddr,
                        zeroAddress
                    ],
                    returns: [
                        ['transactionLimit', (val: any) => val / 10 ** 18],
                        ['dailyLimit', (val: any) => val / 10 ** 18]
                    ]
                })
            } else {
                useAccountStore().socialBalance = 0
                useAccountStore().transactionLimit = 0
                useAccountStore().dailyLimit = 0
            }

           aggregate(calls, deployment.multiConfig).then((res: any) => {
            if (deployment.chainId !== useChainStore().activeChainId || ethAddr !== useAccountStore().getAccountInfo?.ethAddr) return
            useAccountStore().ethBalance = res.results.transformed.ethBalance ?? 0;
            if (!isZero) {
                useAccountStore().socialBalance = res.results.transformed.socialBalance ?? 0;
                useAccountStore().transactionLimit = res.results.transformed.transactionLimit ?? 0;
                useAccountStore().dailyLimit = res.results.transformed.dailyLimit ?? 0;
            }
           }).catch((e: unknown) => {
            console.warn('[updateBalance] failed on', deployment.name, e)
            // A transient RPC failure does not mean the account has no funds.
           })
        }
    }

    const updateHoldingValue = async (list: any) => {
        const accStore = useAccountStore();
        const total = calculateWalletUsd(accStore.ethBalance, useStateStore().ethPrice, list ?? accStore.tokenHoldingList)
        if (total !== null) accStore.holdingValue = total
        return total
    }

    const logout = () => {
        usePrivyStore().logout();
        useAccountStore().clear();
    }

    return {
        accountMismatch,
        bondEthAddress,
        replaceEmptyProfile,
        updateUnreadMessageCount,
        getMessages,
        setMessageReaded,
        profile,
        gotoTwitter,
        checkoutAccessToken,
        updateVPOP,
        updateUserVpLocal,
        updateUserOPLocal,
        checkAccount,
        vp,
        op,
        addBackOp,
        addBackVp,
        checkLogin,
        updateBalance,
        updateHoldingValue,
        logout
    }
}
