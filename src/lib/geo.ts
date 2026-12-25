/** Distances, map tiles and lines on the globe. Everything here is pure maths. */

export type LatLon = { lat: number; lon: number }
/** A line as the map wants it: [longitude, latitude] pairs. */
export type Line = [number, number][]
export type Bounds = { w: number; s: number; e: number; n: number }

const RAD = Math.PI / 180
const EARTH_KM = 6371

export function distanceKm(a: LatLon, b: LatLon): number {
  const h =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Compass direction from a to b in degrees, 0 = north, 90 = east. */
export function bearing(a: LatLon, b: LatLon): number {
  const dLon = (b.lon - a.lon) * RAD
  const y = Math.sin(dLon) * Math.cos(b.lat * RAD)
  const x =
    Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
    Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
export const compassWord = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]

/** The web-map tile that contains a point. Must match tile_of() in the data pipeline. */
export function tileOf(lat: number, lon: number, z: number): { x: number; y: number } {
  const n = 2 ** z
  const la = Math.max(-85.0511, Math.min(85.0511, lat)) * RAD
  const x = Math.floor(((lon + 180) / 360) * n)
  const y = Math.floor(((1 - Math.asinh(Math.tan(la)) / Math.PI) / 2) * n)
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) }
}

export function tilesInBounds(b: Bounds, z: number): { x: number; y: number }[] {
  const a = tileOf(b.n, Math.max(-180, b.w), z)
  const c = tileOf(b.s, Math.min(179.9999, b.e), z)
  const out: { x: number; y: number }[] = []
  for (let x = a.x; x <= c.x; x++) for (let y = a.y; y <= c.y; y++) out.push({ x, y })
  return out
}

export function boundsAround(p: LatLon, km: number): Bounds {
  const dLat = km / 111.32
  const dLon = km / (111.32 * Math.max(0.05, Math.cos(p.lat * RAD)))
  return { w: p.lon - dLon, e: p.lon + dLon, s: p.lat - dLat, n: p.lat + dLat }
}

export function lineBounds(line: Line): Bounds {
  const b = { w: Infinity, s: Infinity, e: -Infinity, n: -Infinity }
  for (const [lon, lat] of line) {
    b.w = Math.min(b.w, lon)
    b.e = Math.max(b.e, lon)
    b.s = Math.min(b.s, lat)
    b.n = Math.max(b.n, lat)
  }
  return b
}

/** Google's polyline encoding; Valhalla uses six decimals. */
export function decodePolyline(text: string, precision = 6): Line {
  const factor = 10 ** precision
  const line: Line = []
  let i = 0
  let lat = 0
  let lon = 0
  while (i < text.length) {
    for (const axis of [0, 1]) {
      let shift = 0
      let result = 0
      let byte: number
      do {
        byte = text.charCodeAt(i++) - 63
        result |= (byte & 0x1f) << shift
        shift += 5
      } while (byte >= 0x20)
      const delta = result & 1 ? ~(result >> 1) : result >> 1
      if (axis === 0) lat += delta
      else lon += delta
    }
    line.push([lon / factor, lat / factor])
  }
  return line
}

/** Kilometres driven at every point of the line. */
export function cumulativeKm(line: Line): number[] {
  const out = [0]
  for (let i = 1; i < line.length; i++) {
    out.push(
      out[i - 1] +
        distanceKm({ lon: line[i - 1][0], lat: line[i - 1][1] }, { lon: line[i][0], lat: line[i][1] }),
    )
  }
  return out
}

export function pointAtKm(line: Line, cum: number[], km: number): LatLon {
  if (km <= 0) return { lon: line[0][0], lat: line[0][1] }
  let lo = 0
  let hi = cum.length - 1
  if (km >= cum[hi]) return { lon: line[hi][0], lat: line[hi][1] }
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= km) lo = mid
    else hi = mid
  }
  const f = (km - cum[lo]) / (cum[hi] - cum[lo] || 1)
  return {
    lon: line[lo][0] + (line[hi][0] - line[lo][0]) * f,
    lat: line[lo][1] + (line[hi][1] - line[lo][1]) * f,
  }
}

/**
 * Finds how close points are to a long line without comparing every point with
 * every segment: segments are sorted into a grid first.
 */
export class LineIndex {
  private cells = new Map<string, number[]>()
  readonly cum: number[]
  constructor(
    readonly line: Line,
    private cell = 0.05,
  ) {
    this.cum = cumulativeKm(line)
    for (let i = 1; i < line.length; i++) {
      const [x1, y1] = line[i - 1]
      const [x2, y2] = line[i]
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / cell))
      let last = ''
      for (let s = 0; s <= steps; s++) {
        const k = this.key(x1 + ((x2 - x1) * s) / steps, y1 + ((y2 - y1) * s) / steps)
        if (k === last) continue
        last = k
        const list = this.cells.get(k)
        if (list) {
          if (list[list.length - 1] !== i) list.push(i)
        } else this.cells.set(k, [i])
      }
    }
  }
  private key(lon: number, lat: number) {
    return Math.floor(lon / this.cell) + ':' + Math.floor(lat / this.cell)
  }
  get km() {
    return this.cum[this.cum.length - 1]
  }
  /** Distance from the line and position along it, or null if farther than maxKm. */
  near(p: LatLon, maxKm: number): { offKm: number; atKm: number } | null {
    const squeeze = Math.max(0.05, Math.cos(p.lat * RAD))
    const reachLat = Math.ceil(maxKm / 111.32 / this.cell)
    const reachLon = Math.ceil(maxKm / (111.32 * squeeze) / this.cell)
    const cx = Math.floor(p.lon / this.cell)
    const cy = Math.floor(p.lat / this.cell)
    let best = Infinity
    let at = 0
    for (let gx = cx - reachLon; gx <= cx + reachLon; gx++) {
      for (let gy = cy - reachLat; gy <= cy + reachLat; gy++) {
        for (const i of this.cells.get(gx + ':' + gy) ?? []) {
          const [x1, y1] = this.line[i - 1]
          const [x2, y2] = this.line[i]
          const ax = (x1 - p.lon) * squeeze * 111.32
          const ay = (y1 - p.lat) * 111.32
          const bx = (x2 - p.lon) * squeeze * 111.32
          const by = (y2 - p.lat) * 111.32
          const dx = bx - ax
          const dy = by - ay
          const len2 = dx * dx + dy * dy
          const f = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0
          const d = Math.hypot(ax + dx * f, ay + dy * f)
          if (d < best) {
            best = d
            at = this.cum[i - 1] + (this.cum[i] - this.cum[i - 1]) * f
          }
        }
      }
    }
    return best <= maxKm ? { offKm: best, atKm: at } : null
  }
}

/** Fewer points, same shape: Douglas-Peucker with a tolerance in metres. */
export function simplify(line: Line, metres: number): Line {
  if (line.length < 3) return line
  const keep = new Uint8Array(line.length)
  keep[0] = keep[line.length - 1] = 1
  const stack: [number, number][] = [[0, line.length - 1]]
  const tol = metres / 1000
  while (stack.length) {
    const [a, b] = stack.pop()!
    const squeeze = Math.cos(line[a][1] * RAD) * 111.32
    const dx = (line[b][0] - line[a][0]) * squeeze
    const dy = (line[b][1] - line[a][1]) * 111.32
    const len = Math.hypot(dx, dy)
    let worst = 0
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const px = (line[i][0] - line[a][0]) * squeeze
      const py = (line[i][1] - line[a][1]) * 111.32
      const f = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / (len * len))) : 0
      const d = Math.hypot(px - dx * f, py - dy * f)
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (worst > tol && at > 0) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return line.filter((_, i) => keep[i])
}
