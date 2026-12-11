import {usePrivy} from '@privy-io/react-auth';

export default function Wallet({address}) {
    const {ready, authenticated, user, exportWallet} = usePrivy();
    const canExport = ready && authenticated && address && user?.linkedAccounts.some(account =>
        account.type === 'wallet' &&
        account.walletClientType === 'privy' &&
        account.chainType === 'ethereum' &&
        account.address.toLowerCase() === address.toLowerCase()
    );

    return (
        <button onClick={() => exportWallet({address})} disabled={!canExport}
                className='h-8 ml-3 bg-gradient-primary rounded-full px-3 text-white text-h5 hover:opacity-90 transition-all duration-200'>
            Export
        </button>
    );
}
