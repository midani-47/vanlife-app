/**
 * Saves an area so that it works without a connection: map tiles, letters and
 * all places in it.
 *
 * OpenFreeMap allows this for apps as long as a download is started by the
 * user, stays below 3,000 tiles and 50 MB, and runs at most four requests at a
 * time. The limits below are a little stricter.
 */
import { services } from '../config'
import { tilesInBounds, type Bounds } from './geo'
import { DATA_ZOOM, dataUrl, tileNames } from './spots'

export const CACHES = { areas: 'areas-v1', data: 'data-v1', fonts: 'fonts-v1' }
const MOST_TILES = 2500
const MOST_BYTES = 45e6
const LANES = 4
const DEEPEST = 14 // the map is drawn from these tiles at every closer zoom

/** The map server puts a weekly version into every address; a saved tile is found without it. */
export const tileKey = (z: number, x: number, y: number) => `${services().map}/planet/${z}/${x}/${y}.pbf`

const tileList = (b: Bounds, maxZoom: number) =>
  Array.from({ length: maxZoom + 1 }, (_, z) => tilesInBounds(b, z).map((t) => ({ z, ...t }))).flat()

/** The closest zoom that still fits the limits, and what that means. */
export function planArea(b: Bounds): { maxZoom: number; tiles: number } | null {
  for (let z = DEEPEST; z >= 9; z--) {
    const n = Array.from({ length: z + 1 }, (_, i) => {
      const k = 2 ** i
      return (Math.floor(((b.e - b.w) / 360) * k) + 2) * (Math.floor(((b.n - b.s) / 180) * k * 1.3) + 2)
    }).reduce((a, x) => a + x, 0)
    if (n <= MOST_TILES * 3) {
      const tiles = tileList(b, z).length
      if (tiles <= MOST_TILES) return { maxZoom: z, tiles }
    }
  }
  return null
}

export const DETAIL_WORDS = (z: number) => (z >= 14 ? 'every street' : z >= 12 ? 'all roads and villages' : z >= 10 ? 'main roads and towns' : 'an overview')

export async function saveArea(b: Bounds, maxZoom: number, progress: (done: number, total: number) => void, signal: AbortSignal): Promise<{ bytes: number; tiles: number }> {
  if (!('caches' in window)) throw new Error('This browser cannot store maps.')
  const info = (await (await fetch(`${services().map}/planet`, { signal })).json()) as { tiles: string[] }
  const template = info.tiles[0]
  const [areas, data, fonts] = await Promise.all([caches.open(CACHES.areas), caches.open(CACHES.data), caches.open(CACHES.fonts)])
  await caches.open('info-v1').then((c) => c.put(`${services().map}/planet`, new Response(JSON.stringify(info), { headers: { 'Content-Type': 'application/json' } })))

  const jobs: { url: string; key: string; cache: Cache; optional?: boolean }[] = []
  for (const f of ['index.json', 'overview.json', 'meta.json']) jobs.push({ url: dataUrl(f), key: dataUrl(f), cache: data })
  for (const layer of ['sleep', 'service', 'limits'] as const)
    for (const name of await tileNames(layer, b)) jobs.push({ url: dataUrl(`${layer}/${name}.json`), key: dataUrl(`${layer}/${name}.json`), cache: data })
  for (const font of ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'])
    for (const range of ['0-255', '256-511', '8192-8447']) {
      const url = `${services().map}/fonts/${encodeURIComponent(font)}/${range}.pbf`
      jobs.push({ url, key: url, cache: fonts, optional: true })
    }
  for (const t of tileList(b, maxZoom)) {
    const url = template.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))
    jobs.push({ url, key: tileKey(t.z, t.x, t.y), cache: areas, optional: true })
  }

  let next = 0
  let done = 0
  let bytes = 0
  const lane = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]
      signal.throwIfAborted()
      if (bytes > MOST_BYTES) throw new Error('This area is larger than the free map service allows. Zoom in and save a smaller one.')
      const have = job.cache === data ? undefined : await job.cache.match(job.key)
      if (have) bytes += Number(have.headers.get('Content-Length') ?? 0) || (await have.clone().blob()).size
      else {
        const answer = await fetch(job.url, { signal })
        if (answer.ok || answer.status === 204) {
          const body = await answer.blob()
          bytes += body.size
          await job.cache.put(job.key, new Response(body, { headers: { 'Content-Type': answer.headers.get('Content-Type') ?? 'application/octet-stream', 'Content-Length': String(body.size) } }))
        } else if (!job.optional) throw new Error('The place data did not load completely. Try again.')
      }
      progress(++done, jobs.length)
    }
  }
  await Promise.all(Array.from({ length: LANES }, lane))
  return { bytes, tiles: jobs.length }
}

/** Removes the map tiles of an area, except those another saved area needs too. */
export async function removeArea(b: Bounds, maxZoom: number, others: { bounds: Bounds; maxZoom: number }[]): Promise<void> {
  const keep = new Set(others.flatMap((o) => tileList(o.bounds, o.maxZoom)).map((t) => tileKey(t.z, t.x, t.y)))
  const cache = await caches.open(CACHES.areas)
  for (const t of tileList(b, maxZoom)) {
    const key = tileKey(t.z, t.x, t.y)
    if (!keep.has(key)) await cache.delete(key)
  }
}

/** Does the area contain at least one place with data? The sea does not need saving. */
export const hasData = async (b: Bounds) => (await tileNames('sleep', b)).length > 0
export const dataZoom = DATA_ZOOM
