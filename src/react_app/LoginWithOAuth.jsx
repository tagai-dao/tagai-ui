import {useLoginWithOAuth, usePrivy} from '@privy-io/react-auth';
import {useCallback, useEffect, useRef, useState} from "react";
import emitter from "@/utils/emitter.ts";
import {runNativeBrowserOAuth} from "@/utils/native.ts";
import {Capacitor, registerPlugin} from '@capacitor/core';
import {usePrivyStore} from "@/stores/privy";
import {clearBlinkLoginReturn, saveBlinkLoginReturn} from '@/utils/blinkLoginReturn.ts';

export default function LoginWithOAuth({returnPath, provider = 'twitter', label = 'Log in with Twitter', compact = false, pokemon = false, desktop = false}) {
    const { state, loading, initOAuth } = useLoginWithOAuth();
    const { getAccessToken } = usePrivy();
    const privyStore = usePrivyStore();
    const [ isLoading, setIsLoading] = useState(false);
    const reportedErrorRef = useRef('');
    const startedRef = useRef(false);

    const reportAuthError = useCallback((error) => {
        const errorKey = [
            error?.privyErrorCode,
            error?.data?.code,
            error?.message ?? String(error ?? '')
        ].filter(Boolean).join(':');

        if (!errorKey || reportedErrorRef.current === errorKey) return;

        reportedErrorRef.current = errorKey;
        emitter.emit('authError', error);
    }, []);

    useEffect(() => {
        const platform = Capacitor.getPlatform();
        if (platform !== 'android' && !(platform === 'ios' && provider === 'google')) return;
        let disposed = false;
        const handles = [];
        const keep = (handle) => disposed ? handle.remove() : handles.push(handle);
        import('@capacitor/app').then(({App}) => App.addListener('appStateChange', ({isActive}) => {
            // Returning without authorizing must not leave the button disabled.
            if (isActive) setIsLoading(false);
        })).then(keep);
        registerPlugin('NativeOAuth').addListener('openFailed', () => {
            if (!startedRef.current) return;
            startedRef.current = false;
            reportAuthError(new Error('Unable to open the authorization browser. Please try again.'));
            setIsLoading(false);
        }).then(keep);
        return () => { disposed = true; handles.forEach(handle => handle.remove()); };
    }, [provider, reportAuthError]);

    useEffect(() => {
        if (!pokemon || Capacitor.isNativePlatform()) return;
        // Returning from X can restore the document without remounting the modal.
        const restore = (event) => {
            if (!event.persisted) return;
            startedRef.current = false;
            setIsLoading(false);
        };
        window.addEventListener('pageshow', restore);
        return () => window.removeEventListener('pageshow', restore);
    }, [pokemon]);

    const handleLogin = async () => {
        if (pokemon && startedRef.current) return;
        try {
            setIsLoading(true);
            startedRef.current = true;
            reportedErrorRef.current = '';
            // A fresh ordinary login supersedes a cancelled Blinks attempt.
            // Do not clear on component mount: native OAuth remounts on return.
            if (!returnPath) clearBlinkLoginReturn();
            if (returnPath && !saveBlinkLoginReturn(returnPath)) {
                throw new Error('Unable to save the Blinks return page. Allow site storage and try again.');
            }
            // Studio may have no TagAI account while Privy still has a session.
            // Start a fresh X flow on the user's explicit sign-in click.
            if ((pokemon || desktop || provider === 'google') && await getAccessToken()) await privyStore.signOut();
            window.localStorage.setItem('lastLoginTime', '0');
            await runNativeBrowserOAuth(() => initOAuth({ provider }), provider);
        } catch (err) {
            console.error(err);
            startedRef.current = false;
            reportAuthError(err);
            setIsLoading(false);
        }
    };

    useEffect(() => {
        console.log('state', state.status)
        console.log('loading', loading)
        if(state.status==="error" && startedRef.current) {
            startedRef.current = false;
            reportAuthError(state.error)
            setIsLoading(false);
        }
        if(state.status==="done" || state.status==="success") {
            startedRef.current = false;
            setIsLoading(false);
        }
    }, [state, loading, reportAuthError])

    return (
        <button type="button" onClick={handleLogin} disabled={isLoading}
                className='min-h-12 w-full px-3 py-2 bg-gradient-primary rounded-full flex justify-center items-center gap-2 disabled:opacity-50'>
            <span className={compact ? 'text-white text-sm leading-tight' : 'text-white text-h5'}>{label}</span>
            {isLoading && (
                // 加载动画，使用 Tailwind CSS 的 animate-spin
               <div className="animate-spin">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-white">
                    <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="31.416" strokeDashoffset="31.416">
                        <animate attributeName="stroke-dasharray" dur="2s" values="0 31.416;15.708 15.708;0 31.416" repeatCount="indefinite"/>
                        <animate attributeName="stroke-dashoffset" dur="2s" values="0;-15.708;-31.416" repeatCount="indefinite"/>
                    </circle>
                </svg>
               </div>
            )}
        </button>
    );
}
