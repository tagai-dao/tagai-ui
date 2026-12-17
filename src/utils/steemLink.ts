import bs58 from 'bs58'
import { bytesToHex, sha256 } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import steem from 'steem'

export function postingPublic(wif: string): string {
  try {
    if (!/^5[1-9A-HJ-NP-Za-km-z]{50}$/.test(wif)) return ''
    const raw = bs58.decode(wif)
    if (raw.length !== 37 || raw[0] !== 128) return ''
    const checksum = sha256(sha256(raw.slice(0, 33)), 'bytes')
    if (!raw.slice(33).every((b, i) => b === checksum[i])) return ''
    return steem.auth.wifToPublic(wif)
  } catch { return '' }
}

export async function signLink(wif: string, twitterId: string, name: string, nonce: string, votes: boolean, posts: boolean) {
  const pub = postingPublic(wif)
  if (!pub || !/^[a-f0-9]{64}$/.test(nonce)) throw new Error('INVALID')
  const signer = privateKeyToAccount(bytesToHex(bs58.decode(wif).slice(1, 33)))
  const message = JSON.stringify(['tagai.fun/steem/link/v1', twitterId, name, pub, nonce, votes, posts])
  const signature = await signer.signMessage({ message })
  return { pub, name, nonce, votes, posts, signature, ...(votes || posts ? { wif } : {}) }
}
