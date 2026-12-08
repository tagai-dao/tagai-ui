import type {Address, PublicClient} from 'viem'
export const core: Address
export const multicallAddress: Address
export function readDrawQuote(client: PublicClient, wallet: Address): Promise<{
    price: readonly [bigint,bigint,bigint]; minimum: bigint; balance: bigint; gasPrice: bigint
}>
