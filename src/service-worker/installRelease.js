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

export async function installRelease(release, manifest, event) {
  const cache = await self.caches.open(release.strategy.cacheName)
  const existing = new Set((await cache.keys()).map(request => request.url))
  const pack = manifest.find(entry => entry.pack)?.pack
  const jobs = manifest.map(entry => {
    const url = new URL(entry.url, self.location.href).href
    const cacheKey = release.getCacheKeyForURL(url)
    return { entry, url, cacheKey, missing: !existing.has(cacheKey) }
  })
  const count = jobs.filter(job => job.missing && job.entry.packed).length
  const bundle = pack && count >= 20 ? downloadPack(pack) : undefined
  // Start individual network requests while the bundle is in flight.
  jobs.sort((a, b) => Number(b.missing && !b.entry.packed) - Number(a.missing && !a.entry.packed))
  let next = 0
  async function installNext() {
    while (next < jobs.length) {
      const { entry, url, cacheKey, missing } = jobs[next++]
      if (bundle && missing && entry.packed) {
        const source = (await bundle)?.[entry.url]
        if (typeof source === 'string') {
          const response = new Response(source, { headers: { 'Content-Type': 'application/javascript' } })
          const request = new Request(cacheKey)
          if (!usablePrecacheResponse(request, response)) throw Error('Invalid packaged script')
          await cache.put(request, response)
          continue
        }
      }
      // Workbox validates existing hits, fetches misses and handles redirects.
      // Await both the response and the final cache write before activating.
      const request = new Request(url, { credentials: 'same-origin', integrity: entry.integrity })
      await Promise.all(release.strategy.handleAll({ event, request, params: { cacheKey } }))
    }
  }
  await Promise.all(Array.from({ length: 8 }, installNext))
}
