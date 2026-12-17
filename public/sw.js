import { installRelease } from '../src/service-worker/installRelease.js'
import { setCacheNameDetails } from 'workbox-core'
import { PrecacheController, PrecacheRoute, cleanupOutdatedCaches } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { validatedPrecachePlugin, navigationDenylist, usablePrecacheResponse, isReleaseAsset, pruneReleases } from '../src/service-worker/precachePolicy.js'

// Reuse the validated cache so upgrades only download changed assets.
setCacheNameDetails({ prefix: 'tagai-validated-v1' })
const release = new PrecacheController({ plugins: [validatedPrecachePlugin] })
const manifest = self.__WB_MANIFEST
release.addToCacheList(manifest)
cleanupOutdatedCaches()

self.addEventListener('install', event => {
  // A failed or incomplete download must leave the working release in control.
  event.waitUntil(installRelease(release, manifest, event).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  // Replace Workbox's immediate removal of all old chunks with one release
  // of overlap. Claiming clients does not navigate or reload open pages.
  event.waitUntil(self.clients.claim())
  event.waitUntil(self.caches.open(release.strategy.cacheName).then(cache =>
    pruneReleases(cache, release.getURLsToCacheKeys(), self.registration.scope)
  ))
})

registerRoute(new PrecacheRoute(release))
registerRoute(new NavigationRoute(release.createHandlerBoundToURL('/index.html'), {
  denylist: navigationDenylist,
}))

// Old tabs can still lazy-load their own fingerprinted modules. Never fall
// back to an old HTML shell, an API response or another origin's cache.
registerRoute(
  ({ sameOrigin, url }) => sameOrigin && isReleaseAsset(url),
  async ({ request }) => {
    const cache = await self.caches.open(release.strategy.cacheName)
    return usablePrecacheResponse(request, await cache.match(request)) || fetch(request)
  },
)
