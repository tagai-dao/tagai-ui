import { installRelease } from '../src/service-worker/installRelease.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { validatedPrecachePlugin as plugin, navigationDenylist, pruneReleases } from '../src/service-worker/precachePolicy.js'

const request = path => new Request(`https://tagai.fun${path}`)
const response = (mime, status = 200) => new Response('body', { status, headers: { 'content-type': mime } })

test('HTML fallbacks cannot poison script, stylesheet or image precaches', async () => {
  for (const path of ['/assets/rhV4Swap-ahM51Hmh.js', '/assets/index.css', '/favicon.ico']) {
    assert.equal(await plugin.cacheWillUpdate({ request: request(path), response: response('text/html') }), null)
    assert.equal(await plugin.cachedResponseWillBeUsed({ request: request(path), cachedResponse: response('text/html') }), null)
  }
})
test('valid release assets and index remain cacheable; failures do not', async () => {
  for (const [path, mime] of [['/assets/index.js', 'application/javascript; charset=utf-8'], ['/assets/main.mjs', 'text/javascript'], ['/assets/main.css', 'text/css'], ['/index.html', 'text/html'], ['/logo.svg', 'image/svg+xml']]) {
    const valid = response(mime)
    assert.equal(await plugin.cacheWillUpdate({ request: request(path), response: valid }), valid)
    assert.equal(await plugin.cachedResponseWillBeUsed({ request: request(path), cachedResponse: valid }), valid)
    assert.equal(await plugin.cacheWillUpdate({ request: request(path), response: response(mime, 404) }), null)
  }
})
test('precache fetch revalidates old HTTP responses without altering URLs', async () => {
  const original = request('/assets/index.js')
  const fetched = await plugin.requestWillFetch({ request: original })
  assert.equal(fetched.cache, 'reload')
  assert.equal(fetched.url, original.url)
})

// Run the real worker entry with stubbed Workbox boundaries: verify the route
// uses the release's precached shell and validation precedes precaching.
const built = await build({
  stdin: { contents: readFileSync('public/sw.js', 'utf8'), resolveDir: `${process.cwd()}/public`, sourcefile: 'sw.js', loader: 'js' },
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'workbox-test', setup(build) {
    build.onResolve({ filter: /^workbox-/ }, args => ({ path: args.path, namespace: 'mock' }))
    build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
      const f = globalThis.swFixture;
      export const setCacheNameDetails = value => f.cacheDetails = value;
      export const cleanupOutdatedCaches = () => {};
      export class PrecacheController {
        constructor({plugins}) { f.plugins = plugins }
        addToCacheList(entries) { if (!f.plugins?.length) throw Error('Missing validation') }
        strategy = { cacheName: 'test', handleAll: () => [f.download, Promise.resolve()] }
        getCacheKeyForURL(url) { return url }
        createHandlerBoundToURL(url) { return () => f.cached[url] }
      }
      export class PrecacheRoute {}
      export const registerRoute = (route, handler) => f.routes.push({route, handler});
      export class NavigationRoute { constructor(handler, options) { this.handler=handler; this.options=options; } }
    `, loader: 'js' }))
  } }],
})
test('root and chain-prefixed refreshes use the same release shell, while assets and OAuth bypass it', async () => {
  const previousSelf = globalThis.self
  let skips=0
  const listeners={}
  globalThis.self = { location: {href:'https://tagai.fun/sw.js'},
    caches: { open: async () => ({ keys: async () => [] }) },
    __WB_MANIFEST: [{url:'index.html'}], addEventListener(name,fn) {listeners[name]=fn}, skipWaiting(){skips++} }
  globalThis.swFixture = { routes: [], cached: { '/index.html': 'release-A' } }
  try {
    await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`)
    const f = globalThis.swFixture
    const event = { waitUntil(promise) { this.done = promise } }
    f.download = Promise.reject(Error('invalid chunk'))
    listeners.install(event)
    await assert.rejects(event.done, /invalid chunk/)
    assert.equal(skips, 0)
    f.download = Promise.resolve()
    listeners.install(event)
    assert.equal(skips, 0, 'wait for the complete download')
    await event.done
    assert.equal(skips, 1)
    assert.equal(f.cacheDetails.prefix, 'tagai-validated-v1')
    assert.equal(f.routes.length, 3)
    const route = f.routes[1].route
    const matches = (path, sameOrigin = true) => f.routes[2].route({ sameOrigin, url: new URL(request(path).url) })
    assert.equal(matches('/assets/ProfileView-Df4OvJez.js'), true)
    assert.equal(matches('/assets/ProfileView-Df4OvJez.js', false), false)
    for (const path of ['/index.html', '/assets/app.js', '/api/data-abcdefgh.js', '/assets/app-abcdefgh.js?v=1']) {
      assert.equal(matches(path), false)
    }
    for (const path of ['/', '/bsc', '/rh', '/bsc/baskets/0x123', '/rh/tag-detail/TAG?referee=alice']) {
      assert.equal(route.options.denylist.some(rule => rule.test(path)), false)
      assert.equal(await route.handler({ request: request(path) }), 'release-A')
    }
    for (const path of ['/assets/main.js', '/api/foo', '/.well-known/test', '/native-oauth-redirect.html', '/native-oauth-redirect', '/native-oauth-redirect?privy_oauth_code=test', '/actions.json', '/sw.js', '/manifest.webmanifest']) {
      assert.equal(navigationDenylist.some(rule => rule.test(path)), true, path)
    }
  } finally {
    globalThis.self = previousSelf
    delete globalThis.swFixture
  }
})
test('upgrading legacy caches retains only the previous release alongside the current one', async () => {
  const scope = 'https://tagai.fun/'
  const keys = new Map()
  const cache = {
    keys: async () => [...keys.keys()].map(url => new Request(url)),
    match: async key => keys.get(key)?.clone(),
    put: async (key, value) => keys.set(key, value),
    delete: async req => keys.delete(req.url),
  }
  const chunk = v => scope + 'assets/main-' + v.repeat(8) + '.js'
  const shell = v => scope + 'index.html?__WB_REVISION__=' + v
  function install(v) {
    const urls = [chunk(v), shell(v)]
    for (const url of urls) keys.set(url, new Response(v))
    return new Map(urls.map(url => [url, url]))
  }
  install('a')
  await pruneReleases(cache, install('b'), scope)
  assert.ok(keys.has(chunk('a')))
  assert.ok(!keys.has(shell('a')))
  install('x') // partial, never activated
  await pruneReleases(cache, install('c'), scope)
  assert.ok(!keys.has(chunk('x')))
  assert.ok(!keys.has(chunk('a')))
  assert.ok(keys.has(chunk('b')))
  assert.ok(!keys.has(shell('b')))
  assert.ok(keys.has(shell('c')) && keys.has(chunk('c')))
})

test('updates never force navigation of open forms or wallet sessions', () => {
  for (const path of ['src/main.ts', 'public/sw.js', 'src/service-worker/updates.ts']) {
    assert.doesNotMatch(readFileSync(path, 'utf8'), /location\.reload|\.navigate\(/)
  }
  assert.match(readFileSync('vite.config.ts','utf8'),/registerType:\s*'prompt'/)
})

test('first install stays quiet, background changes notify on return, and checks are throttled', async () => {
  const client = await build({
    entryPoints: ['src/service-worker/updates.ts'], bundle: true, write: false,
    format: 'esm', define: { 'import.meta.env.PROD': 'true' },
    plugins: [{ name: 'notifications', setup(builder) {
      builder.onResolve({ filter: /^(element-plus|@\/lang)$/ }, args => ({ path: args.path, namespace: 'mock' }))
      builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
        contents: 'export const ElNotification = () => notices++; export default {global:{t:key=>key}}'
      }))
    }}],
    banner: { js: `
      export let notices = 0, checks = 0, now = 0;
      export const advance = () => now += 300000;
      const Date = { now: () => now }, location = { protocol: 'https:' };
      export const workers = Object.assign(new EventTarget(), {
        getRegistration: async () => ({update: () => {checks++}})
      });
      const navigator = {serviceWorker: workers, onLine: true};
      export const document = new EventTarget();
      const window = Object.assign(new EventTarget(), {setInterval(){}});
    ` }
  })
  const page = await import(`data:text/javascript;base64,${Buffer.from(client.outputFiles[0].text).toString('base64')}`)
  page.watchForUpdates()
  const activate = () => {
    page.workers.controller = {}
    page.workers.dispatchEvent(new Event('controllerchange'))
  }
  activate()
  assert.equal(page.notices, 0)
  page.document.hidden = true
  page.advance()
  activate()
  await Promise.resolve()
  assert.equal(page.notices, 0)
  assert.equal(page.checks, 0)
  page.document.hidden = false
  for (let i = 0; i < 2; i++) page.document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  assert.equal(page.notices, 1)
  assert.equal(page.checks, 1)
})

test('precache pack, fallback and bounded Workbox downloads', async t => {
  const pack = {url:'assets/pwa-test.json', integrity:'sha256-test'}
  const files = Array.from({length: 32}, (_, i) => ({url:'assets/script'+i+'-abcdefgh.js', packed:true}))
  const scope = 'https://tagai.fun/'
  const cached = new Map()
  const cache = {
    keys: async () => [...cached.keys()].map(url => new Request(url)),
    put: async (req, res) => cached.set(req.url, await res.text()),
  }
  const previous = globalThis.self
  globalThis.self = { location:{href:scope}, caches:{ open:async () => cache } }
  t.after(() => {globalThis.self = previous})
  let active = 0, peak = 0, calls = 0
  const release = {
    getCacheKeyForURL: url => url,
    strategy: {
      handleAll({request, params}) {
        assert.equal(request.url, params.cacheKey)
        calls++
        peak = Math.max(peak, ++active)
        return [Promise.resolve(), new Promise(done => setImmediate(() => { active--; done() }))]
      }
    }
  }
  const fetchPack = t.mock.method(globalThis,'fetch',async () => Response.json(
    Object.fromEntries(files.map(e => [e.url,'export default 1']))))
  const install = () => installRelease(release, [{url:'index.html',pack}, ...files], {})
  await install()
  assert.equal(active, 0)
  assert.equal(calls, 1)
  assert.equal(cached.size, files.length)
  assert.equal(fetchPack.mock.calls[0].arguments[1].integrity, pack.integrity)
  cached.delete(scope + files[0].url)
  await install()
  assert.equal(fetchPack.mock.callCount(), 1, 'one changed chunk should skip the pack')
  cached.clear()
  fetchPack.mock.mockImplementation(async () => {throw Error('integrity mismatch')})
  calls = 0
  await install()
  assert.equal(calls, files.length + 1)
  assert.equal(peak, 8)
  assert.equal(active, 0)
})

test('local reuse requires a byte-for-byte match after updating dependency fingerprints', async () => {
  const { reuseScript } = await import('../src/service-worker/installRelease.js')
  const { createHash } = await import('node:crypto')
  const old = 'import "./api-aaaaaaaa.js";import "./view-bbbbbbbb.js";import("./api-aaaaaaaa.js")'
  const next = old.replaceAll('aaaaaaaa', 'cccccccc').replace('bbbbbbbb', 'dddddddd')
  const entry = { refs: ['cccccccc', 'dddddddd'], sha256: createHash('sha256').update(next).digest('base64') }
  assert.equal(await reuseScript(old, entry), next)
  assert.equal(await reuseScript(old + ' ', entry), undefined)
  assert.equal(await reuseScript(old, { ...entry, refs: entry.refs.slice().reverse() }), undefined)
  assert.equal(await reuseScript('not the original script', entry), undefined)
})
