import type {WalletClient} from 'viem'
import type {bsc} from 'viem/chains'
import type {Transport} from 'viem'
export function connectedSigner(address: string): Promise<WalletClient<Transport, typeof bsc>>
