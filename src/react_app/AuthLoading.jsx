import {isDesktopLoginPath} from '../utils/desktopLogin';
import {useLoginWithOAuth, useOAuthTokens, useWallets, usePrivy, useCreateWallet} from "@privy-io/react-auth";
import {privyGoogleLogin, privyLogin} from "../apis/api.ts";
import emitter from "../utils/emitter.ts";
import {useEffect, useLayoutEffect, useRef, useState} from "react";
import { bondEthByPrivyAccToken } from '@/apis/api.ts';
import { useAccountStore } from "@/stores/web3";
import {usePrivyStore} from "@/stores/privy";
import {findConnectedEmbeddedWallet, ensureConnectedEmbeddedWallet, waitForConnectedEmbeddedWallet} from './embeddedWallet.mjs';

/** PrivyProvider 已配置 createOnLogin: 'all-users'，嵌入式钱包由 SDK 创建；此处仅在后端仍需绑定时调用 bond API */
export default function AuthLoading() {
    const twitterGrant = useRef(false);
    const completionTimer = useRef(null);
    useEffect(() => () => {
        clearTimeout(completionTimer.current);
        completionTimer.current = null;
    }, []);
    const { state, loading } = useLoginWithOAuth({
        onComplete: async ({loginMethod}) => {
            if (loginMethod === 'google') await finishGoogleLogin();
            // Login and X token delivery are separate SDK callbacks. Give the
            // grant time to arrive before offering a fresh Studio sign-in.
            if (loginMethod !== 'twitter') return;
            watchDesktopGrant();
        },
    });
    function watchDesktopGrant() {
        if (twitterGrant.current || completionTimer.current ||
            !isDesktopLoginPath(sessionStorage.getItem('login-redirect'))) return;
        const session = accStore.sessionVersion;
        completionTimer.current = setTimeout(() => {
            if (!twitterGrant.current && accStore.isSessionCurrent(session) &&
                isDesktopLoginPath(sessionStorage.getItem('login-redirect')) &&
                !accStore.getAccountInfo?.accessToken)
                emitter.emit('authError', 'X authorization did not return a token');
        }, 8000);
    }
    useEffect(() => {
        if (state.status === 'done' && new URLSearchParams(window.location.search).get('privy_oauth_provider') === 'twitter')
            watchDesktopGrant();
    }, [state.status]);
    const {wallets, ready} = useWallets()
    const { getAccessToken, logout, user, authenticated, ready: authReady } = usePrivy();
    const { createWallet } = useCreateWallet();
    const accStore = useAccountStore();
    const privyStore = usePrivyStore();
    useLayoutEffect(() => {
        if (authReady) return privyStore.registerLogout(logout);
    }, [authReady, logout]);
    useLayoutEffect(() => {
        privyStore.checkoutWallet = () => {
            const account = accStore.getAccountInfo;
            if (!authenticated || !ready || !account?.accessToken) return;
            if (account.walletType === 1 && account.ethAddr) {
                return findConnectedEmbeddedWallet(wallets, account.ethAddr);
            }
            // External-wallet accounts can also have a separate Privy wallet under
            // the same X identity. Never replace their default payment address.
            if (!account.twitterId || !user?.linkedAccounts?.some(a =>
                a.type === 'twitter_oauth' && String(a.subject) === String(account.twitterId))) return;
            const embedded = wallets.filter(w => findConnectedEmbeddedWallet([w]) &&
                user.linkedAccounts.some(a => a.type === 'wallet' && a.walletClientType === 'privy' &&
                    a.address?.toLowerCase() === w.address.toLowerCase()));
            if (embedded.length === 1) return embedded[0];
        };
        return () => { privyStore.checkoutWallet = null; };
    }, [authenticated, ready, user, wallets]);
    const walletsRef = useRef(wallets);
    walletsRef.current = wallets;

    /** Keep wallet setup alive when the login modal closes or OAuth returns. */
    const [pendingWalletBinding, setPendingWalletBinding] = useState(null);
    const walletBindingInFlightRef = useRef(false);

    const googleLoginInFlight = useRef(false);

    async function finishGoogleLogin() {
        const session = accStore.sessionVersion;
        if (googleLoginInFlight.current || !accStore.isSessionCurrent(session)) return;
        googleLoginInFlight.current = true;
        try {
            const token = await getAccessToken();
            if (!accStore.isSessionCurrent(session)) return;
            if (!token) throw new Error('Failed to get Privy access token');
            const userInfo = await privyGoogleLogin(token);
            if (!accStore.isSessionCurrent(session)) return;
            if (!userInfo?.twitterId) throw new Error('Google sign-in returned no TagAI account');
            privyStore.walletBinding = true;
            setPendingWalletBinding({
                identity: userInfo.twitterId,
                accountType: 5,
                userInfo,
                session,
            });
            emitter.emit('authSuccess', userInfo);
        } catch (error) {
            if (!accStore.isSessionCurrent(session)) return;
            if (!accStore.getAccountInfo) await logout().catch(() => {});
            if (accStore.isSessionCurrent(session)) emitter.emit('authError', error);
        } finally {
            googleLoginInFlight.current = false;
        }
    }

    useEffect(() => {
        const handleWalletBindingRequest = (request) => {
            if (accStore.loggingOut || !request?.identity || ![0, 1, 5].includes(request.accountType)) return;
            privyStore.walletBinding = true;
            setPendingWalletBinding({ ...request, session: accStore.sessionVersion });
        };

        emitter.on('privyWalletBindingRequested', handleWalletBindingRequest);
        return () => emitter.off('privyWalletBindingRequested', handleWalletBindingRequest);
    }, []);

    /**
     * Email login is rendered inside a modal, but wallet creation can complete
     * after that modal closes. Keep the whole create -> provider -> verified
     * backend binding sequence in this persistent component.
     */
    useEffect(() => {
        if (!pendingWalletBinding || !ready || walletBindingInFlightRef.current) {
            return;
        }

        const request = pendingWalletBinding;
        const isCurrent = () => accStore.isSessionCurrent(request.session);
        if (!isCurrent()) { setPendingWalletBinding(null); return; }
        walletBindingInFlightRef.current = true;
        (async () => {
            try {
                const { identity, accountType, userInfo } = request;
                const getWallets = () => walletsRef.current;
                const isolatedWallet = accountType === 5 || Boolean(userInfo?.walletSetup);
                const wallet = isolatedWallet
                    ? await resolveAccountWallet(userInfo, getWallets, createWallet)
                    : await ensureConnectedEmbeddedWallet(getWallets, createWallet);

                if (!isCurrent()) return;
                if (!wallet?.address) {
                    throw new Error('Privy did not return an embedded Ethereum wallet');
                }

                const provider = await wallet.getEthereumProvider();
                if (!isCurrent()) return;
                const publishProvider = () => {
                    privyStore.ethersProvider = provider;
                    emitter.emit('walletProvider', provider);
                };
                if (!isolatedWallet) publishProvider();

                const backendAddr = userInfo?.ethAddr
                    ? String(userInfo.ethAddr).toLowerCase()
                    : '';
                const needsBinding = backendAddr !== wallet.address.toLowerCase();

                if (needsBinding) {
                    const privyAccessToken = await getAccessToken();
                    if (!isCurrent()) return;
                    if (!privyAccessToken) {
                        throw new Error('Failed to get Privy access token for wallet binding');
                    }

                    // Privy's client wallet can be ready shortly before the
                    // Admin API linked_accounts view. Retry that propagation
                    // window while keeping the binding server-verified.
                    let bindingError;
                    for (let attempt = 0; attempt < 5; attempt += 1) {
                        if (!isCurrent()) return;
                        try {
                            await bondEthByPrivyAccToken(identity, wallet.address, privyAccessToken);
                            bindingError = null;
                            break;
                        } catch (error) {
                            bindingError = error;
                            if (attempt < 4) {
                                await new Promise(resolve => window.setTimeout(resolve, 500 * (attempt + 1)));
                            }
                        }
                    }
                    if (bindingError) throw bindingError;
                }

                if (!isCurrent()) return;
                if (isolatedWallet) publishProvider();
                accStore.setAccount({
                    ...accStore.getAccountInfo,
                    ethAddr: wallet.address,
                    walletType: 1,
                    accountType,
                });
                await privyStore.initWallet();
            } catch (error) {
                if (!isCurrent()) return;
                console.error('Failed to create or bind embedded wallet:', error);
                emitter.emit('walletError', error);
            } finally {
                if (isCurrent()) privyStore.walletBinding = false;
                walletBindingInFlightRef.current = false;
                setPendingWalletBinding(current => current === request ? null : current);
            }
        })();
    }, [pendingWalletBinding, ready, wallets, getAccessToken, createWallet]);

    // useEffect(() => {
    //     async function checkMfa() {
    //         if (user && user.mfaMethods.length === 0) {
    //             console.log('no mfa')
    //             let count = 0;
    //             while(count < 10 && !accStore.twitterId) {
    //                 await sleep(0.5)
    //                 count++
    //             }
    //             if (accStore.getWalletType == 'privy') {
    //                 showMfaEnrollmentModal().then(() => {
    //                     window.localStorage.setItem('lastLoginTime', Date.now().toString());
    //                 })
    //             }
    //         }
    //         console.log('user', user)
    //     }
    //     checkMfa()
    // }, [user])

    useEffect(() => {
        let cancelled = false;
        const session = accStore.sessionVersion;
        async function getWalletProvider() {
            if (!accStore.isSessionCurrent(session) || !accStore.getAccountInfo) return;
            if(ready) {
                console.log('wallets', wallets)
                if (wallets.length === 0) {
                    return;
                }
                console.log('wallets2', wallets)
                // The binding coordinator owns provider setup while a login is pending.
                if (pendingWalletBinding) return;
                const account = accStore.getAccountInfo;
                const isolatedWallet = account.accountType === 5 || Boolean(account.walletSetup);
                if (isolatedWallet && !account.ethAddr) return;
                const wallet = findConnectedEmbeddedWallet(walletsRef.current,
                    isolatedWallet ? account.ethAddr : undefined);

                if (!wallet) {
                    return;
                }
                try {
                    const provider = await wallet.getEthereumProvider()
                    if (cancelled || !accStore.isSessionCurrent(session) || !accStore.getAccountInfo) return;
                    // Persist provider state directly as well as emitting the legacy
                    // event, so Vue initialization cannot miss a one-shot event.
                    privyStore.ethersProvider = provider
                    emitter.emit('walletProvider', provider)

                    // Never request a diagnostic signature on login/session restoration.
                } catch (error) {
                    if (cancelled || !accStore.isSessionCurrent(session)) return;
                    privyStore.walletBinding = false
                    console.error('Failed to initialize embedded wallet provider:', error)
                    emitter.emit('walletError', error)
                }
            }

        }
        getWalletProvider()
        return () => { cancelled = true; };
    }, [ready, wallets, pendingWalletBinding]);

    useEffect(() => {
        console.log('state', state.status)
        console.log('loading', loading)
        // Native return remounts without the login modal. Forward completion
        // errors here too, so /callback does not wait forever on an expired code.
        if (state.status === 'error') emitter.emit('authError', state.error)
    }, [state, loading])

    const {reauthorize} = useOAuthTokens({
        onOAuthTokenGrant: async ({oAuthTokens, user}) => {
            if (oAuthTokens?.provider !== 'twitter') return;
            clearTimeout(completionTimer.current);
            twitterGrant.current = true;
            const session = accStore.sessionVersion;
            if (!accStore.isSessionCurrent(session)) return;
            try {
                const privyAccessToken = await getAccessToken()
                if (!accStore.isSessionCurrent(session)) return;
                if (!privyAccessToken) {
                    console.error('Failed to get Privy access token')
                    emitter.emit('authError', 'Failed to get Privy access token')
                    return
                }
                
                const userInfo = await privyLogin(privyAccessToken, oAuthTokens.accessToken, oAuthTokens.refreshToken)
                if (!accStore.isSessionCurrent(session)) return;
                
                if (!userInfo) {
                    console.error('privyLogin returned null or undefined')
                    emitter.emit('authError', 'Login failed: No user info returned')
                    return
                }
                
                // 嵌入式钱包由 Privy createOnLogin 创建；wallet 就绪后由 effect 决定是否 bondEthByPrivyAccToken
                if (!userInfo.ethAddr || Number(userInfo.walletType) === 1) {
                    if (!/^\d+$/.test(String(userInfo.twitterId ?? ''))) {
                        throw new Error('Twitter login returned an invalid account identity');
                    }
                    privyStore.walletBinding = true;
                    setPendingWalletBinding({
                        identity: String(userInfo.twitterId),
                        accountType: 0,
                        userInfo,
                        session,
                    });
                }
                emitter.emit('authSuccess', userInfo)
            } catch (error) {
                if (!accStore.isSessionCurrent(session)) return;
                console.error('Twitter OAuth token grant error:', error)
                emitter.emit('authError', error)
            }
        }
    });
    return (<></>)
}

async function resolveAccountWallet(userInfo, getWallets, createWallet) {
    const expectedAddress = userInfo?.ethAddr || userInfo?.walletSetup?.availableAddress;
    if (expectedAddress) return waitForConnectedEmbeddedWallet(getWallets, expectedAddress);
    if (!userInfo?.walletSetup?.createAdditional) {
        return ensureConnectedEmbeddedWallet(getWallets, createWallet);
    }

    const wallet = await createWallet({ createAdditional: true });
    if (!wallet?.address) throw new Error('Privy did not return the new wallet address');
    return waitForConnectedEmbeddedWallet(getWallets, wallet.address);
}
