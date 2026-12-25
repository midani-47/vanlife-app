/** Finds places by name with Photon, the free search engine for OpenStreetMap. */
import { services } from '../config'
import { distanceKm, type LatLon } from './geo'

export type Place = LatLon & {
  name: string
  where: string
  zoom: number
  /** Only the outline of the municipality was found. Its middle can be a mountain. */
  area?: boolean
}

export type PhotonFeature = {
  geometry: { coordinates: [number, number] }
  properties: {
    name?: string; street?: string; housenumber?: string; city?: string; county?: string; state?: string
    country?: string; type?: string; osm_key?: string
  }
}

const ZOOMS: Record<string, number> = { country: 6, state: 8, county: 10, city: 11.5, district: 13, locality: 13, street: 15, house: 16 }

/** Europe with its neighbours, from the Canary Islands to the Caucasus: west, south, east, north. */
const REGION = [-32, 27, 45, 72]

function read(f: PhotonFeature): Place {
  const p = f.properties
  const name = p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ')
  const where = [...new Set([p.name ? p.street : undefined, p.city, p.state, p.country])].filter((x) => x && x !== name)
  return {
    name: name || 'Place',
    where: where.join(', '),
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    zoom: ZOOMS[p.type ?? ''] ?? 13,
    ...(p.osm_key === 'boundary' && (p.type === 'city' || p.type === 'district') ? { area: true } : {}),
  }
}

/**
 * Makes a short list out of the answer. An area is replaced by the village of
 * the same name, and lines that would read the same appear only once.
 */
export function tidy(features: PhotonFeature[]): Place[] {
  const villages = features.filter((f) => f.properties.osm_key === 'place').map(read)
  const lines = new Map<string, Place>()
  for (const found of features.map(read)) {
    const place = (found.area && villages.find((v) => v.name === found.name && distanceKm(v, found) < 25)) || found
    const line = `${place.name}|${place.where}`
    if (!lines.has(line)) lines.set(line, place)
  }
  return [...lines.values()].slice(0, 6)
}

/** Looks up the village if only its area was found. Never fails and never takes long. */
export async function village(p: Place): Promise<Place> {
  if (!p.area) return p
  try {
    const box = [p.lon - 0.3, p.lat - 0.2, p.lon + 0.3, p.lat + 0.2].map((n) => n.toFixed(2)).join()
    const answer = await fetch(`${services().search}/api/?q=${encodeURIComponent(p.name)}&limit=5&lang=en&osm_tag=place&bbox=${box}`, { signal: AbortSignal.timeout(3000) })
    const near = ((await answer.json()) as { features: PhotonFeature[] }).features.map(read)
    const real = near.find((v) => v.name === p.name) ?? near.find((v) => v.name.includes(p.name))
    return real ? { ...p, lat: real.lat, lon: real.lon, area: false } : p
  } catch {
    return p
  }
}

/** "48.21, 16.37" typed into the search box is a place as well. */
export function parseCoordinates(text: string): LatLon | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)$/)
  if (!m) return null
  const lat = Number(m[1])
  const lon = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null
}

export async function searchPlaces(text: string, near: LatLon | null, signal: AbortSignal): Promise<Place[]> {
  const point = parseCoordinates(text)
  if (point) return [{ ...point, name: `${point.lat}, ${point.lon}`, where: 'Coordinates', zoom: 14 }]
  const bias = near ? `&lat=${near.lat.toFixed(1)}&lon=${near.lon.toFixed(1)}&zoom=6&location_bias_scale=0.5` : ''
  const ask = async (box: string) => {
    const answer = await fetch(`${services().search}/api/?q=${encodeURIComponent(text)}&limit=10&lang=en${box}${bias}`, { signal })
    if (!answer.ok) throw new Error(`The search answered ${answer.status}`)
    return tidy(((await answer.json()) as { features: PhotonFeature[] }).features)
  }
  // Without this limit half of the answers are streets in America with European names.
  const [w, south, e, n] = REGION
  const here = !near || (near.lon > w && near.lon < e && near.lat > south && near.lat < n)
  const found = here ? await ask(`&bbox=${REGION.join()}`) : []
  return found.length ? found : ask('')
}

async function nearest(p: LatLon): Promise<PhotonFeature | undefined> {
  const answer = await fetch(`${services().search}/reverse?lat=${p.lat.toFixed(5)}&lon=${p.lon.toFixed(5)}&lang=en&limit=1`)
  return answer.ok ? ((await answer.json()) as { features: PhotonFeature[] }).features[0] : undefined
}

/** What is right at a point that was picked on the map: a house, a street, a church. */
export async function nameOf(p: LatLon): Promise<Place | null> {
  const found = await nearest(p)
  return found ? { ...read(found), ...p } : null
}

/** The town or village a point belongs to, for the yellow sign in the journal. */
export async function townOf(p: LatLon): Promise<string | null> {
  const found = await nearest(p)
  if (!found) return null
  const { type, city } = found.properties
  return (type !== 'city' && city) || read(found).name
}
