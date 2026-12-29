/**
 * Service worker: the part of the app that keeps working without a connection.
 * The build fills in the two names below (see vite.config.ts).
 */
const FILES = ["./","assets/index-ByaBnFtP.js","assets/engine-CTQlpzjF.js","assets/barlow-latin-400-normal-qiz4-Cze.woff2","assets/barlow-latin-500-normal-BPAOfeC8.woff2","assets/barlow-latin-600-normal-DILqtrty.woff2","assets/barlow-latin-700-normal-A9pxMQ4z.woff2","assets/barlow-latin-ext-400-normal-HxX4XjxC.woff2","assets/barlow-latin-ext-500-normal-DOaysfXq.woff2","assets/barlow-latin-ext-600-normal-B8NK_A3D.woff2","assets/barlow-latin-ext-700-normal-BLuWmldJ.woff2","assets/barlow-semi-condensed-latin-600-normal-BkLiAYu4.woff2","assets/barlow-semi-condensed-latin-700-normal-BpqDG8I9.woff2","assets/barlow-semi-condensed-latin-ext-600-normal-BkQ9hN72.woff2","assets/barlow-semi-condensed-latin-ext-700-normal-BhgEo64M.woff2","assets/engine-Do8bDHir.css","assets/index-BhOnP5oN.css","assets/maplibre-gl-worker-b0PAxB_f.js","config.json","icons/192.png","icons/512.png","icons/apple.png","icons/icon.svg","icons/maskable.png","manifest.webmanifest"]
const SHELL = 'shell-12fda044597c'
const AREAS = 'areas-v1' // tiles of areas the user saved; never cleaned automatically
const TILES = 'tiles-v1' // tiles seen lately
const DATA = 'data-v1'
const INFO = 'info-v1' // map description, weather
const MOST_TILES = 1200

const HERE = new URL('./', self.location).href

self.addEventListener('install', (e) => {
  // A file in assets/ never changes under the same name, so the copy that the browser just loaded will do.
  const get = (f) => new Request(new URL(f, HERE), { cache: f.startsWith('assets/') ? 'default' : 'reload' })
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map(get))))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if ((name.startsWith('shell-') && name !== SHELL) || name === 'fonts-v1') await caches.delete(name) // the first versions kept map letters
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (e) => {
  if (e.data === 'use-now') self.skipWaiting()
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  if (request.mode === 'navigate' && url.href.startsWith(HERE)) return e.respondWith(shell(new Request(HERE), request))
  if (url.href.startsWith(HERE + 'data/')) {
    const list = /\/(index|meta|overview)\.json$/.test(url.pathname)
    return e.respondWith(list ? networkFirst(request, DATA, 4000) : staleWhileRevalidate(e, request, DATA))
  }
  if (url.href === HERE + 'config.json') return e.respondWith(networkFirst(request, INFO, 3000))
  if (url.href.startsWith(HERE)) return e.respondWith(shell(request, request))

  // Map tiles: .../planet/20261220_001001_pt/9/275/177.pbf. The version changes every week, the key does not.
  const tile = url.pathname.match(/^\/planet\/[^/]+\/(\d+\/\d+\/\d+)\.pbf$/)
  if (tile) return e.respondWith(mapTile(e, request, `${url.origin}/planet/${tile[1]}.pbf`))
  if (url.pathname === '/planet') return e.respondWith(networkFirst(request, INFO, 4000))
  if (url.pathname === '/v1/forecast') return e.respondWith(networkFirst(request, INFO, 8000))
})

async function shell(key, request) {
  return (await caches.match(key, { cacheName: SHELL, ignoreSearch: true })) ?? fetch(request)
}

async function networkFirst(request, name, patience) {
  const cache = await caches.open(name)
  const have = await cache.match(request)
  const network = fetch(request).then((answer) => {
    if (answer.ok) void cache.put(request, answer.clone())
    return answer
  })
  if (!have) return network
  const slow = new Promise((done) => setTimeout(() => done(have), patience))
  return Promise.race([network.then((a) => (a.ok ? a : have)).catch(() => have), slow])
}

async function staleWhileRevalidate(event, request, name) {
  const cache = await caches.open(name)
  const have = await cache.match(request)
  const network = fetch(request).then(async (answer) => {
    if (answer.ok) await cache.put(request, answer.clone())
    return answer
  })
  if (!have) return network
  event.waitUntil(network.catch(() => undefined))
  return have
}

let sinceCleaning = 0
async function mapTile(event, request, key) {
  const saved = await caches.match(key, { cacheName: AREAS })
  if (saved) return saved
  const cache = await caches.open(TILES)
  const seen = await cache.match(key)
  if (seen) return seen
  const answer = await fetch(request)
  if (answer.ok || answer.status === 204) {
    event.waitUntil(
      (async () => {
        await cache.put(key, answer.clone())
        if (++sinceCleaning < 60) return
        sinceCleaning = 0
        const keys = await cache.keys() // oldest first
        for (const old of keys.slice(0, Math.max(0, keys.length - MOST_TILES))) await cache.delete(old)
      })(),
    )
  }
  return answer
}
