import { API_BASE_URL } from '@/config/api'
import { createRegistrationQueue } from './v13/registration-queue'

async function sha(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('')
}

export async function manualChallenge(encoded, token) {
  const digest = await sha(encoded)
  const expected = (await sha(token + digest)).slice(0,16)
  return { code: (await sha(digest + token)) + '.' + token, verify: value => value === expected }
}

export async function notifyStudio(port, encoded, action, token, hash) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encoded))
  const digest = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
  const response = await fetch('http://127.0.0.1:' + port + '/studio/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ action, token, hash, digest }),
  })
  if (response.status !== 204) throw Error('Studio 未确认当前项目')
}

// Persist immediately in the regular TagAI recovery queue, but never drain
// unrelated registrations or mount the normal login/binding flow on this page.
export function queueIssue(draft, hash) {
  const { tick, desc, logoUrl, indexConfig, tradeRewardRatioBps, from: ethAddr } = draft
  const form = {
    tick,
    desc,
    logoUrl,
    indexConfig,
    tradeRewardRatioBps,
    ethAddr,
    token: '',
    binanceWalletOnly: false,
    createHash: hash,
    chainId: 56,
    version: 19,
  }
  const scope = API_BASE_URL + ':56'
  const key = 'v13-registration:' + encodeURIComponent(scope) + ':' + hash.toLowerCase()
  createRegistrationQueue({ chainId: 56, scope, storage: localStorage }).enqueue(form)
  return async (saved) => {
    if (saved !== localStorage.getItem('accountInfo')) throw Error()
    const accessToken = JSON.parse(saved).accessToken
    const response = await fetch(API_BASE_URL + '/pump/v19/register', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        'X-Chain-Id': '56',
        AccessToken: accessToken,
        Authorization: 'Bearer ' + accessToken,
      },
      body: JSON.stringify(form),
    })
    const result = await response.json()
    if (!response.ok || result.c !== 0 || !result.d) throw Error()
    localStorage.removeItem(key)
  }
}
