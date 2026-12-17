// A Pages/CDN fallback can return index.html with HTTP 200 for a missing asset.
// Workbox's default status-only check would permanently cache it as JavaScript.
export function usablePrecacheResponse(request, response) {
  if (!response || !response.ok) return null
  const path = new URL(request.url).pathname
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (/\.(?:m?js)$/.test(path) && !/^(?:application|text)\/(?:x-)?(?:java|ecma)script$/.test(mime)) return null
  if (/\.css$/.test(path) && mime !== 'text/css') return null
  if (/\.html$/.test(path) && mime !== 'text/html') return null
  if (!/\.html$/.test(path) && mime === 'text/html') return null
  return response
}

export const validatedPrecachePlugin = {
  // Revalidate even hashed URLs when migrating from a poisoned HTTP cache.
  requestWillFetch: async ({ request }) => new Request(request, { cache: 'reload' }),
  cacheWillUpdate: async ({ request, response }) => usablePrecacheResponse(request, response),
  cachedResponseWillBeUsed: async ({ request, cachedResponse }) => usablePrecacheResponse(request, cachedResponse),
}

// Only app navigations use the cached shell. Keep assets, endpoints and the
// native OAuth trampoline out of the SPA fallback.
export const navigationDenylist = [
  // The host canonicalizes .html to extensionless URLs. Both are OAuth pages,
  // never the SPA shell (which cannot access the native WebView's PKCE state).
  /^\/native-oauth-redirect(?:\.html)?(?:\?|$)/,
  /^\/(?:assets|api|downloads|app-updates|\.well-known)(?:\/|$)/,
  /^\/[^/?]+\.(?:html|js|css|json|webmanifest|ico|png|svg|txt|xml)(?:\?|$)/,
]

export function isReleaseAsset(url) {
  return !url.search && /^\/assets\/[^/]+-[\w-]{8}\.(?:m?js|css)$/.test(url.pathname)
}

// Store the active asset list inside this scoped precache. On the first
// migration there is no list yet, so keep the legacy hashed chunks once.
export async function pruneReleases(cache, urlsToKeys, scope) {
  const marker = new URL('__tagai_active_assets__', scope).href
  const saved = await cache.match(marker)
  const previous = saved && new Set(await saved.json())
  const current = new Set(urlsToKeys.values())
  const assets = [...current].filter(key => isReleaseAsset(new URL(key)))
  for (const request of await cache.keys()) {
    if (request.url === marker || current.has(request.url)) continue
    if (previous ? previous.has(request.url) : isReleaseAsset(new URL(request.url))) continue
    await cache.delete(request)
  }
  await cache.put(marker, Response.json(assets))
}
