/** Which country is this point in, and what does it say about sleeping in a van? */
import { feature } from 'topojson-client'
import type { Topology, GeometryCollection } from 'topojson-specification'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import borders from '../data/borders.json'
import rulesFile from '../data/rules.json'
import type { Bounds, LatLon, Line } from './geo'

export type Status = 'ok' | 'rest' | 'local' | 'no'
export type Source = { url: string; publisher: string; date: string; quote: string }
export type Country = {
  cc: string
  name: string
  /** As written on the sign at the border. */
  native: string
  eu: boolean
  status: Status
  short: string
  detail: string
  fine: string | null
  roads: { type: 'vignette' | 'distance toll' | 'some tolls' | 'free'; url: string; note?: string }
  sources: Source[]
  certainty: 'high' | 'medium' | 'low'
  conflict: string | null
}

export const COUNTRIES = rulesFile.countries as Country[]
export const RULES_CHECKED = rulesFile.checked
const byCode = new Map(COUNTRIES.map((c) => [c.cc, c]))
export const country = (cc: string | null | undefined) => (cc ? byCode.get(cc) : undefined)
/** The English name, also of a country without an entry in the rules. */
export const countryName = (cc: string): string =>
  country(cc)?.name ?? (cc === 'GB-NIR' ? 'Northern Ireland' : new Intl.DisplayNames('en-GB', { type: 'region' }).of(cc) ?? cc)

export const STATUS_WORDS: Record<Status, { short: string; long: string }> = {
  ok: { short: 'Allowed', long: 'Sleeping in a legally parked van is allowed' },
  rest: { short: 'To rest', long: 'One night to rest, no camping' },
  local: { short: 'Depends', long: 'Decided locally, look for signs' },
  no: { short: 'Not allowed', long: 'Use campsites and official stopovers' },
}
export const ROAD_WORDS: Record<Country['roads']['type'], string> = {
  vignette: 'Vignette needed on motorways',
  'distance toll': 'Motorways charge by distance',
  'some tolls': 'Tolls on some roads, bridges or tunnels',
  free: 'No motorway charge for vans up to 3.5 t',
}

type Ring = number[][]
/** `at` is a point well inside the country, where the map puts its sign. */
type Border = { cc: string; at?: number[] }
type Borders = FeatureCollection<MultiPolygon, Border>

const topology = borders as unknown as Topology<{ countries: GeometryCollection<Border> }>

/** The border between England and Scotland, from the Solway Firth to the coast north of Berwick. */
const SCOTTISH_BORDER: Ring = [
  [-3.05, 54.99], [-3.0, 55.055], [-2.89, 55.13], [-2.69, 55.22], [-2.59, 55.287], [-2.478, 55.354], [-2.37, 55.39], [-2.233, 55.43], [-2.178, 55.476],
  [-2.209, 55.503], [-2.24, 55.54], [-2.334, 55.637], [-2.241, 55.654], [-2.158, 55.722], [-2.09, 55.765], [-2.08, 55.8], [-2.035, 55.811],
]
/** The middle of the Solway Firth, which separates the two coasts. */
const SOLWAY: Ring = [[-9, 54.3], [-6, 54.4], [-4, 54.7], [-3.6, 54.76], [-3.4, 54.925], [-3.21, 54.97], [-3.05, 54.987]]

function partOfBritain(lon: number, lat: number): 'GB' | 'GB-SCT' | 'GB-NIR' {
  if (lat > 54 && (lat < 55 ? lon < -5.42 : lat < 55.32 && lon < -5.9)) return 'GB-NIR'
  if (lat > 55.811) return 'GB-SCT'
  const i = SOLWAY.findIndex((p) => p[0] >= lon)
  if (i < 1) return 'GB'
  const [x1, y1] = SOLWAY[i - 1]
  const [x2, y2] = SOLWAY[i]
  return lat > y1 + ((y2 - y1) * (lon - x1)) / (x2 - x1) ? 'GB-SCT' : 'GB'
}

/**
 * Scotland has its own access law, and there is no entry for Northern Ireland,
 * so the United Kingdom is cut into three. Islands belong to one part as a
 * whole; the main island is walked around and both halves closed at the border.
 */
const BRITISH_SIGNS: Record<string, number[]> = { GB: [-1.3, 52.6], 'GB-SCT': [-4.2, 56.9], 'GB-NIR': [-6.8, 54.6] }

function cutBritain(polygons: Ring[][]): Borders['features'] {
  const parts: Record<string, Ring[][]> = { GB: [], 'GB-SCT': [], 'GB-NIR': [] }
  for (const rings of polygons) {
    const coast = rings[0].slice(0, -1) // the last point repeats the first
    const north = coast.map(([lon, lat]) => partOfBritain(lon, lat) === 'GB-SCT')
    const start = north.findIndex((n, i) => n && !north[(i + coast.length - 1) % coast.length])
    const middle = [0, 1].map((k) => coast.reduce((sum, p) => sum + p[k], 0) / coast.length)
    if (start < 0 || coast.length < 100) {
      parts[partOfBritain(middle[0], middle[1])].push(rings)
      continue
    }
    const walk = [...coast.slice(start), ...coast.slice(0, start)]
    const length = walk.findIndex(([lon, lat]) => partOfBritain(lon, lat) !== 'GB-SCT')
    const scottish = walk.slice(0, length)
    const english = walk.slice(length)
    const endsEast = scottish[length - 1][0] > scottish[0][0]
    const border = endsEast ? [...SCOTTISH_BORDER].reverse() : SCOTTISH_BORDER
    parts['GB-SCT'].push([[...scottish, ...border, scottish[0]]])
    parts.GB.push([[...english, ...[...border].reverse(), english[0]]])
  }
  return Object.entries(parts).map(([cc, coordinates]) => ({ type: 'Feature', properties: { cc, at: BRITISH_SIGNS[cc] }, geometry: { type: 'MultiPolygon', coordinates } }))
}

const asDrawn = feature(topology, topology.objects.countries) as Borders
export const borderShapes: Borders = {
  type: 'FeatureCollection',
  features: asDrawn.features.flatMap((f) => (f.properties.cc === 'GB' ? cutBritain(f.geometry.coordinates) : [f])),
}

type Shape = { cc: string; rings: Ring[]; w: number; e: number; s: number; n: number }

const shapes: Shape[] = borderShapes.features.flatMap((f) =>
  f.geometry.coordinates.map((rings) => {
    const xs = rings[0].map((p) => p[0])
    const ys = rings[0].map((p) => p[1])
    return {
      cc: f.properties.cc, rings,
      w: Math.min(...xs), e: Math.max(...xs), s: Math.min(...ys), n: Math.max(...ys),
    }
  }),
)

function insideRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[j]
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside
  }
  return inside
}

/** The box around the mainland of a country (its largest piece). */
export function countryBounds(cc: string): Bounds | null {
  const pieces = shapes.filter((s) => s.cc === cc)
  if (!pieces.length) return null
  const { w, e, s, n } = pieces.reduce((a, b) => ((b.e - b.w) * (b.n - b.s) > (a.e - a.w) * (a.n - a.s) ? b : a))
  return { w, e, s, n }
}

const inShape = (p: LatLon, s: Shape) =>
  p.lon >= s.w && p.lon <= s.e && p.lat >= s.s && p.lat <= s.n &&
  insideRing(p.lon, p.lat, s.rings[0]) && !s.rings.slice(1).some((hole) => insideRing(p.lon, p.lat, hole))

/** The countries within reach of a point, the nearest first; 0 km means inside. */
function around(p: LatLon, reachKm: number): { cc: string; km: number }[] {
  const squeeze = Math.cos((p.lat * Math.PI) / 180) * 111.32
  const reachLat = reachKm / 111.32
  const reachLon = reachKm / squeeze
  const found = new Map<string, number>()
  for (const s of shapes) {
    if (p.lon < s.w - reachLon || p.lon > s.e + reachLon || p.lat < s.s - reachLat || p.lat > s.n + reachLat) continue
    let best = inShape(p, s) ? 0 : Infinity
    for (const ring of best ? s.rings : []) {
      for (let i = 1; i < ring.length; i++) {
        const ax = (ring[i - 1][0] - p.lon) * squeeze
        const ay = (ring[i - 1][1] - p.lat) * 111.32
        const dx = (ring[i][0] - p.lon) * squeeze - ax
        const dy = (ring[i][1] - p.lat) * 111.32 - ay
        const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
        best = Math.min(best, Math.hypot(ax + dx * f, ay + dy * f))
      }
    }
    if (best <= reachKm && best < (found.get(s.cc) ?? Infinity)) found.set(s.cc, best)
  }
  return [...found].map(([cc, km]) => ({ cc, km })).sort((a, b) => a.km - b.km)
}

/**
 * The country code at a point, or null. Coasts are drawn roughly, so a point
 * just off a coast is given to the nearest country.
 */
export function countryAt(p: LatLon): string | null {
  return shapes.find((s) => inShape(p, s))?.cc ?? around(p, 15)[0]?.cc ?? null
}

/** The other country if a border is so close that the outline cannot be trusted. */
export const acrossTheBorder = (p: LatLon, cc: string | null) => around(p, 1.5).find((x) => x.cc !== cc)?.cc ?? null

/** The countries a route passes through, in order, each once. */
export function countriesAlong(line: Line): string[] {
  const out: string[] = []
  const step = Math.max(1, Math.floor(line.length / 400))
  for (let i = 0; i < line.length; i += step) {
    const cc = countryAt({ lon: line[i][0], lat: line[i][1] })
    if (cc && !out.includes(cc)) out.push(cc)
  }
  return out
}
