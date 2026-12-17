import { usablePrecacheResponse } from './precachePolicy.js'

// Use the original files for very small deltas and on hosts missing the pack.
async function downloadPack(pack) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetch(pack.url, {
      integrity: pack.integrity, signal: controller.signal, cache: 'reload',
    })
    if (response.ok && response.headers.get('content-type')?.startsWith('application/json')) {
      return await response.json()
    }
  } catch {
    // Failed integrity checks, timeouts and invalid JSON use Workbox below.
  } finally {
    clearTimeout(timer)
  }
}

// The bundler embeds dependency fingerprints in each importer. A small change
// can therefore rename dozens of otherwise identical modules. Only accept a
// reconstructed file when every byte matches the new build's SHA-256.
export async function reuseScript(source, { refs, sha256 }) {
  const mapping = new Map()
  const candidate = source.replace(/-([\w-]{8})\.js\b/g, (_, hash) => {
    if (!mapping.has(hash)) mapping.set(hash, refs[mapping.size])
    return '-' + mapping.get(hash) + '.js'
  })
  if (mapping.size !== refs.length) return
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(candidate))
  if (btoa(String.fromCharCode(...new Uint8Array(digest))) === sha256) return candidate
}

async function parallel(items, run) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, async () => {
    while (next < items.length) await run(items[next++])
  }))
}

async function storeScript(cache, key, source) {
  const response = new Response(source, { headers: { 'Content-Type': 'application/javascript' } })
  const request = new Request(key)
  if (!usablePrecacheResponse(request, response)) throw Error('Invalid packaged script')
  await cache.put(request, response)
}

export async function installRelease(release, manifest, event) {
  const cache = await self.caches.open(release.strategy.cacheName)
  const existing = new Set((await cache.keys()).map(request => request.url))
  const pack = manifest.find(entry => entry.pack)?.pack
  const jobs = manifest.map(entry => {
    const url = new URL(entry.url, self.location.href).href
    const cacheKey = release.getCacheKeyForURL(url)
    return { entry, url, cacheKey, missing: !existing.has(cacheKey) }
  })
  const missingScripts = jobs.filter(job => job.missing && job.entry.sha256)
  if (missingScripts.length && self.crypto?.subtle) {
    const active = await cache.match(new URL('__tagai_active_assets__', self.registration.scope).href)
    const previous = active ? await active.json() : []
    const stem = url => url.replace(/-[\w-]{8}\.js$/, '')
    await parallel(missingScripts, async job => {
      for (const key of previous) {
        if (stem(key) !== stem(job.cacheKey)) continue
        const old = await cache.match(key)
        if (!old) continue
        const source = await reuseScript(await old.text(), job.entry)
        if (source === undefined) continue
        await storeScript(cache, job.cacheKey, source)
        job.reused = true
        break
      }
    })
  }
  const pending = jobs.filter(job => !job.reused)
  const count = pending.filter(job => job.missing && job.entry.packed).length
  const bundle = pack && count >= 20 ? downloadPack(pack) : undefined
  // Start individual network requests while the bundle is in flight.
  pending.sort((a, b) => Number(b.missing && !b.entry.packed) - Number(a.missing && !a.entry.packed))
  await parallel(pending, async ({entry, url, cacheKey, missing}) => {
    if (bundle && missing && entry.packed) {
      const source = (await bundle)?.[entry.url]
      if (typeof source === 'string') return storeScript(cache, cacheKey, source)
    }
    // Await both the Workbox response and the final write before activating.
    const request = new Request(url, { credentials: 'same-origin', integrity: entry.integrity })
    await Promise.all(release.strategy.handleAll({ event, request, params: { cacheKey } }))
  })
}
