/**
 * Reads the spot tiles that pipeline/build_spots.py writes.
 *
 * The world is cut into squares ("tiles"); each square is one small file. Only
 * the squares you look at are loaded. A record is a plain list to keep the
 * files small, and this module turns it into something readable.
 */
import { distanceKm, tilesInBounds, boundsAround, type Bounds, type LatLon } from './geo'

export const DATA_ZOOM = 7

export type SleepKind = 'stopover' | 'campsite' | 'parking' | 'rest_area' | 'services'
export type ServiceKind = 'water' | 'dump' | 'toilets' | 'shower' | 'laundry' | 'lpg' | 'repair' | 'bottles'

const SLEEP_KINDS: SleepKind[] = ['stopover', 'campsite', 'parking', 'rest_area', 'services']
const SERVICE_KINDS: ServiceKind[] = ['water', 'dump', 'toilets', 'shower', 'laundry', 'lpg', 'repair', 'bottles']

/** The order of these names is part of the file format. */
export const SLEEP_BITS = [
  'fee', 'power', 'water', 'dump', 'shower', 'toilets', 'wifi', 'dog', 'motorhome', 'caravan', 'tent', 'reservation',
] as const
export const SERVICE_BITS = ['fee', 'drinkable', 'wheelchair', 'customers', 'seasonal'] as const
export type SleepFact = (typeof SLEEP_BITS)[number]
export type ServiceFact = (typeof SERVICE_BITS)[number]

type Facts = { yes: number; no: number }

export type Spot = LatLon &
  Facts & {
    id: string
    kind: SleepKind
    name: string
    web?: string
    hours?: string
    charge?: string
    maxstay?: string
    phone?: string
    surface?: string
    maxHeight?: number
    maxLength?: number
    maxWeight?: number
    capacity?: number
    /** Last edit in OpenStreetMap as yyyymm. */
    edited?: number
  }

export type Service = LatLon & Facts & { id: string; kind: ServiceKind; name: string }

/** A height limit on a road: a bridge, a tunnel or a bar. Two ends, height in cm. */
export type Limit = { id: string; height: number; a: LatLon; b: LatLon; kind: 'road' | 'tunnel' | 'bar' }

export type Meta = {
  built: string
  osm_date: string
  counts: Record<string, number>
}

/** true = yes, false = no, null = nobody has written it down. */
export function fact(s: Spot, name: SleepFact): boolean | null {
  return read(s, SLEEP_BITS.indexOf(name))
}
export function serviceFact(s: Service, name: ServiceFact): boolean | null {
  return read(s, SERVICE_BITS.indexOf(name))
}
function read(s: Facts, bit: number): boolean | null {
  if (s.yes & (1 << bit)) return true
  if (s.no & (1 << bit)) return false
  return null
}

type Extra = {
  w?: string; h?: string; c?: string; s?: string; p?: string; g?: string
  H?: number; L?: number; W?: number; n?: number; t?: number
}
type SleepRow = [number, string, number, number, number, number, string | 0, Extra | 0]
type ServiceRow = [number, string, number, number, number, number, string | 0]
type LimitRow = [number, number, number, number, number, number, string]

export function decodeSleep(r: SleepRow): Spot {
  const x = r[7] || {}
  return {
    kind: SLEEP_KINDS[r[0]], id: r[1], lat: r[2] / 1e5, lon: r[3] / 1e5, yes: r[4], no: r[5], name: r[6] || '',
    web: x.w, hours: x.h, charge: x.c, maxstay: x.s, phone: x.p, surface: x.g,
    maxHeight: x.H, maxLength: x.L, maxWeight: x.W, capacity: x.n, edited: x.t,
  }
}
export function decodeService(r: ServiceRow): Service {
  return {
    kind: SERVICE_KINDS[r[0] - 10], id: r[1], lat: r[2] / 1e5, lon: r[3] / 1e5, yes: r[4], no: r[5], name: r[6] || '',
  }
}
export function decodeLimit(r: LimitRow): Limit {
  return {
    height: r[0],
    a: { lat: r[1] / 1e5, lon: r[2] / 1e5 },
    b: { lat: r[3] / 1e5, lon: r[4] / 1e5 },
    kind: (['road', 'tunnel', 'bar'] as const)[r[5]],
    id: r[6],
  }
}

type Layer = 'sleep' | 'service' | 'limits'
type Index = Record<Layer, Record<string, number>>
type Item = { sleep: Spot; service: Service; limits: Limit }
const DECODE = { sleep: decodeSleep, service: decodeService, limits: decodeLimit } as {
  [L in Layer]: (row: never) => Item[L]
}

export const dataUrl = (file: string) => new URL('data/' + file, document.baseURI).href

async function getJson<T>(file: string): Promise<T> {
  const answer = await fetch(dataUrl(file))
  if (!answer.ok) throw new Error(`Spot data: ${file} answered ${answer.status}`)
  return answer.json() as Promise<T>
}

let indexOnce: Promise<Index> | undefined
export const loadIndex = () => {
  indexOnce ??= getJson<Index>('index.json').catch((e) => {
    indexOnce = undefined // try again next time, the connection may be back
    throw e
  })
  return indexOnce
}
export const loadMeta = () => getJson<Meta>('meta.json')
export const loadOverview = () => getJson<[number, number, number][]>('overview.json')

const loaded = new Map<string, Promise<unknown[]>>()
const KEEP = 90

async function tile<L extends Layer>(layer: L, name: string): Promise<Item[L][]> {
  const key = `${layer}/${name}`
  let promise = loaded.get(key) as Promise<Item[L][]> | undefined
  if (promise) loaded.delete(key) // move to the end: most recently used
  else {
    promise = getJson<never[]>(key + '.json').then((rows) => rows.map(DECODE[layer]))
    promise.catch(() => loaded.delete(key))
  }
  loaded.set(key, promise)
  if (loaded.size > KEEP) loaded.delete(loaded.keys().next().value!)
  return promise
}

/** Names of the tiles with data that touch an area. */
export async function tileNames(layer: Layer, b: Bounds): Promise<string[]> {
  const index = await loadIndex()
  return tilesInBounds(b, DATA_ZOOM)
    .map((t) => `${t.x}-${t.y}`)
    .filter((n) => index[layer][n])
}

async function inBounds<L extends 'sleep' | 'service'>(layer: L, b: Bounds): Promise<Item[L][]> {
  const names = await tileNames(layer, b)
  const parts = await Promise.all(names.map((n) => tile(layer, n)))
  return parts.flat().filter((s) => s.lon >= b.w && s.lon <= b.e && s.lat >= b.s && s.lat <= b.n)
}

export const spotsIn = (b: Bounds) => inBounds('sleep', b)
export const servicesIn = (b: Bounds) => inBounds('service', b)

export async function limitsIn(b: Bounds): Promise<Limit[]> {
  const names = await tileNames('limits', b)
  const parts = await Promise.all(names.map((n) => tile('limits', n)))
  return parts.flat().filter((l) => l.a.lon >= b.w && l.a.lon <= b.e && l.a.lat >= b.s && l.a.lat <= b.n)
}

export type Near<T> = T & { km: number }

export async function servicesNear(p: LatLon, km: number): Promise<Near<Service>[]> {
  const list = await servicesIn(boundsAround(p, km))
  return list
    .map((s) => ({ ...s, km: distanceKm(p, s) }))
    .filter((s) => s.km <= km)
    .sort((a, b) => a.km - b.km)
}

export async function spotsNear(p: LatLon, km: number): Promise<Near<Spot>[]> {
  const list = await spotsIn(boundsAround(p, km))
  return list
    .map((s) => ({ ...s, km: distanceKm(p, s) }))
    .filter((s) => s.km <= km)
    .sort((a, b) => a.km - b.km)
}

/** Looks one spot up again, for links and saved places. */
export async function findSpot(id: string, at: LatLon): Promise<Spot | undefined> {
  const list = await spotsIn(boundsAround(at, 3))
  return list.find((s) => s.id === id)
}

export const SLEEP_WORDS: Record<SleepKind, string> = {
  stopover: 'Motorhome stopover',
  campsite: 'Campsite',
  parking: 'Car park open to motorhomes',
  rest_area: 'Rest area',
  services: 'Motorway services',
}
export const SERVICE_WORDS: Record<ServiceKind, string> = {
  water: 'Water',
  dump: 'Dump station',
  toilets: 'Toilets',
  shower: 'Shower',
  laundry: 'Laundry',
  lpg: 'LPG',
  repair: 'Camper dealer or workshop',
  bottles: 'Gas bottles',
}

const OSM_TYPE: Record<string, string> = { n: 'node', w: 'way', r: 'relation' }
export const osmUrl = (id: string) => `https://www.openstreetmap.org/${OSM_TYPE[id[0]]}/${id.slice(1)}`
