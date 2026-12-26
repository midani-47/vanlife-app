/**
 * A tiny world for the browser test: three places to sleep, one low bridge and
 * two towns. One local server plays the website, its place data and the four
 * outside services, so the test needs no internet and always sees the same.
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const TOWNS = [
  { name: 'Testdorf', lat: 47.8, lon: 13.04 },
  { name: 'Seestadt', lat: 47.8, lon: 13.4 },
]
export const HOME = TOWNS[0]

// The order of the names is part of the file format, see src/lib/spots.ts.
const SLEEP_BITS = ['fee', 'power', 'water', 'dump', 'shower', 'toilets', 'wifi', 'dog', 'motorhome', 'caravan', 'tent', 'reservation']
const bits = (...names) => names.reduce((sum, n) => sum | (1 << SLEEP_BITS.indexOf(n)), 0)
const e5 = (n) => Math.round(n * 1e5)

const DATA = {
  sleep: [
    [0, 'n1', e5(47.8), e5(13.045), bits('water', 'dump', 'motorhome'), bits('fee'), 'Stellplatz am See', { h: '24/7', s: '3 days' }],
    [1, 'w2', e5(47.81), e5(13.06), bits('fee', 'power', 'water', 'shower', 'toilets'), 0, 'Camping Bergblick', { c: '25 EUR/night' }],
    [2, 'w3', e5(47.795), e5(13.03), 0, bits('fee'), 'Parkdeck Mitte', { H: 2 }],
  ],
  service: [
    [11, 'n11', e5(47.8), e5(13.0455), 0, 1, 'Entsorgung am See'],
    [10, 'n12', e5(47.801), e5(13.05), 2, 1, 'Dorfbrunnen'],
  ],
  // 2.5 m, on the straight road between the two towns
  limits: [[250, e5(47.8), e5(13.2), e5(47.8), e5(13.201), 0, 'w21']],
}

const SQUARE = (() => {
  const n = 2 ** 7
  const lat = (HOME.lat * Math.PI) / 180
  return `${Math.floor(((HOME.lon + 180) / 360) * n)}-${Math.floor(((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n)}`
})()
const placeData = {
  'meta.json': { built: '2026-12-20T02:30Z', osm_date: '2026-12-19', counts: { stopover: 1, campsite: 1, parking: 1 } },
  'overview.json': [[Math.round(HOME.lat * 100), Math.round(HOME.lon * 100), 3]],
  'index.json': Object.fromEntries(Object.entries(DATA).map(([layer, rows]) => [layer, { [SQUARE]: rows.length }])),
  ...Object.fromEntries(Object.entries(DATA).map(([layer, rows]) => [`${layer}/${SQUARE}.json`, rows])),
}

const photon = (t) => ({
  geometry: { coordinates: [t.lon, t.lat] },
  properties: { name: t.name, osm_key: 'place', type: 'city', state: 'Salzburg', country: 'Austria' },
})

/** Two weeks of mild, dry weather. */
function forecast() {
  const time = Array.from({ length: 14 * 24 }, (_, i) => Math.floor(Date.now() / 86_400_000) * 86_400 + i * 3600)
  const hour = (t) => (t / 3600) % 24
  const all = (f) => time.map(f)
  return {
    latitude: HOME.lat, longitude: HOME.lon, utc_offset_seconds: 3600, timezone: 'Europe/Vienna',
    hourly: {
      time, temperature_2m: all((t) => 9 + 5 * Math.sin(((hour(t) - 9) / 12) * Math.PI)), precipitation: all(() => 0), snowfall: all(() => 0),
      weather_code: all(() => 1), wind_speed_10m: all(() => 8), wind_gusts_10m: all(() => 15), wind_direction_10m: all(() => 270),
      shortwave_radiation: all((t) => Math.max(0, 300 * Math.sin(((hour(t) - 7) / 9) * Math.PI))),
    },
  }
}

/** Points as Google's "encoded polyline" with six decimals, as the route service sends them. */
function encode(points) {
  let before = [0, 0]
  return points.map(([lat, lon]) => {
    const now = [Math.round(lat * 1e6), Math.round(lon * 1e6)]
    const text = now.map((v, i) => {
      let n = v - before[i]
      n = n < 0 ? ~(n << 1) : n << 1
      let out = ''
      for (; n >= 32; n >>= 5) out += String.fromCharCode((32 | (n & 31)) + 63)
      return out + String.fromCharCode(n + 63)
    }).join('')
    before = now
    return text
  }).join('')
}
function drive(ask) {
  const legs = ask.locations.slice(1).map((b, i) => {
    const a = ask.locations[i]
    const steps = 60
    const line = Array.from({ length: steps + 1 }, (_, k) => [a.lat + ((b.lat - a.lat) * k) / steps, a.lon + ((b.lon - a.lon) * k) / steps])
    const km = Math.hypot((b.lat - a.lat) * 111, (b.lon - a.lon) * 74.8)
    return { shape: encode(line), summary: { length: km, time: (km / 60) * 3600, has_toll: false, has_ferry: false } }
  })
  return { trip: { legs } }
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }

export async function startWorld() {
  let origin = ''
  let renewed = false // has a new version of the app been published? From then on the network is slow.
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, origin)
    const json = (value) => {
      response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
      response.end(JSON.stringify(value))
    }
    const path = decodeURIComponent(url.pathname)
    const slow = { '/planet': 3000, '/app/manifest.webmanifest': 6000 }[path]
    if (renewed && slow) await new Promise((done) => setTimeout(done, slow))
    // The outside services
    if (path === '/planet') return json({ tilejson: '3.0.0', tiles: [`${origin}/planet/test/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14, vector_layers: [] })
    if (path.endsWith('.pbf')) return response.writeHead(200, { 'content-type': 'application/x-protobuf' }).end()
    if (path === '/api/') return json({ features: TOWNS.filter((t) => t.name.toLowerCase().startsWith(url.searchParams.get('q').toLowerCase())).map(photon) })
    if (path === '/reverse') return json({ features: [photon(HOME)] })
    if (path === '/v1/forecast') return json(forecast())
    if (path === '/route') return json(drive(JSON.parse(url.searchParams.get('json'))))
    // The website, in a folder like on GitHub Pages
    if (!path.startsWith('/app/')) return response.writeHead(404).end()
    const file = path.slice(5) || 'index.html'
    if (file === 'config.json') {
      const config = JSON.parse(await readFile('dist/config.json', 'utf8'))
      return json({ ...config, services: { map: origin, search: origin, weather: origin, routing: origin } })
    }
    if (file.startsWith('data/')) return placeData[file.slice(5)] ? json(placeData[file.slice(5)]) : response.writeHead(404).end()
    try {
      let content = await readFile(join('dist', normalize('/' + file)))
      if (file === 'sw.js' && renewed) content = String(content).replace(/shell-[0-9a-f]+/, 'shell-next')
      response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
      response.end(content)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${server.address().port}`
  return {
    address: `${origin}/app/`,
    renew: () => { renewed = true },
    stop: () => new Promise((done) => {
      server.close(done)
      server.closeAllConnections()
    }),
  }
}
