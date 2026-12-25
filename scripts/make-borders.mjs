/**
 * Cuts Europe out of the public-domain Natural Earth borders (npm package
 * world-atlas, 1:10 million) and writes src/data/borders.json.
 *
 *   node scripts/make-borders.mjs
 *
 * The app uses the file to colour the rules map and to find out which country
 * a point lies in, without asking a server. For that question only the borders
 * on land matter, so they keep their detail; coasts are drawn roughly and tiny
 * islands left out, which makes the file eight times smaller.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const BORDER_DETAIL_KM = 0.1
const COAST_DETAIL_KM = 1.2
const SMALLEST_ISLAND_KM2 = 12

// ISO 3166 numeric code -> the code the app uses
const WITH_RULES = {
  '040': 'AT', 276: 'DE', 756: 'CH', 438: 'LI', 528: 'NL', '056': 'BE', 442: 'LU', 250: 'FR', 826: 'GB', 372: 'IE',
  208: 'DK', 578: 'NO', 752: 'SE', 246: 'FI', 352: 'IS', 233: 'EE', 428: 'LV', 440: 'LT', 380: 'IT', 724: 'ES',
  620: 'PT', 705: 'SI', 191: 'HR', '070': 'BA', 499: 'ME', '008': 'AL', 807: 'MK', 688: 'RS', 300: 'GR', 100: 'BG',
  642: 'RO', 348: 'HU', 703: 'SK', 203: 'CZ', 616: 'PL', 792: 'TR',
}
/** Without an entry in the rules, but needed so that a point there is not given to the wrong country. */
const NEIGHBOURS = {
  804: 'UA', 112: 'BY', 643: 'RU', 498: 'MD', '020': 'AD', 492: 'MC', 674: 'SM', 196: 'CY', 470: 'MT', 504: 'MA',
  '012': 'DZ', 788: 'TN', 268: 'GE', 760: 'SY', 368: 'IQ', 364: 'IR', '051': 'AM', 422: 'LB', 831: 'GG', 832: 'JE',
  833: 'IM', 234: 'FO', 248: 'AX',
}
const CODES = { ...NEIGHBOURS, ...WITH_RULES }
const BOX = { w: -32, e: 50, s: 26, n: 82 } // overseas regions follow other rules

const atlas = JSON.parse(readFileSync('node_modules/world-atlas/countries-10m.json', 'utf8'))
const { scale, translate } = atlas.transform
const RAD = Math.PI / 180

/** An arc as real positions; in the file every point is stored as the step from the one before. */
const decoded = new Map()
function positions(i) {
  if (!decoded.has(i)) {
    let x = 0
    let y = 0
    decoded.set(i, atlas.arcs[i].map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]))
  }
  return decoded.get(i)
}
const ringOf = (arcs) => arcs.flatMap((i) => (i < 0 ? [...positions(~i)].reverse() : positions(i)).slice(1))

function areaKm2(ring) {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    sum += (x2 - x1) * RAD * (2 + Math.sin(y1 * RAD) + Math.sin(y2 * RAD))
  }
  return Math.abs((sum * 6371 * 6371) / 2)
}

/** Douglas-Peucker: drops points that lie closer than `km` to the line without them. */
function simplify(line, km) {
  const keep = new Set([0, line.length - 1])
  // A closed ring has no far end; the point farthest from the start takes that role.
  if (line.length > 3 && String(line[0]) === String(line.at(-1))) {
    const far = line.reduce((best, p, i) => (Math.hypot(p[0] - line[0][0], p[1] - line[0][1]) > Math.hypot(line[best][0] - line[0][0], line[best][1] - line[0][1]) ? i : best), 0)
    keep.add(far)
  }
  const marks = [...keep].sort((a, b) => a - b)
  const stack = marks.slice(1).map((b, i) => [marks[i], b])
  while (stack.length) {
    const [a, b] = stack.pop()
    const sx = Math.cos(line[a][1] * RAD) * 111.32
    const dx = (line[b][0] - line[a][0]) * sx
    const dy = (line[b][1] - line[a][1]) * 111.32
    const len2 = dx * dx + dy * dy
    let worst = km
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const px = (line[i][0] - line[a][0]) * sx
      const py = (line[i][1] - line[a][1]) * 111.32
      const f = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0
      const d = Math.hypot(px - dx * f, py - dy * f)
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (at > 0) {
      keep.add(at)
      stack.push([a, at], [at, b])
    }
  }
  return line.filter((_, i) => keep.has(i))
}

// A piece of line that belongs to two countries is a border on land, every other one is a coast.
const users = new Map()
const matters = new Set() // borders of countries with rules
for (const g of atlas.objects.countries.geometries)
  for (const i of (g.arcs ?? []).flat(3)) {
    const arc = i < 0 ? ~i : i
    users.set(arc, (users.get(arc) ?? 0) + 1)
    if (WITH_RULES[g.id] ?? WITH_RULES[Number(g.id)]) matters.add(arc)
  }
const detail = (arc) => (users.get(arc) > 1 && matters.has(arc) ? BORDER_DETAIL_KM : COAST_DETAIL_KM)

/** The point inside a ring that is farthest from its edge: the best place for a sign. */
function middle(ring) {
  const inside = (x, y) => ring.reduce((is, [x1, y1], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length]
    return y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !is : is
  }, false)
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  let box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  let best = { far: -1, at: [0, 0] }
  for (let round = 0; round < 3; round++) {
    const [w, s, e, n] = box
    for (let i = 0; i <= 24; i++)
      for (let k = 0; k <= 24; k++) {
        const x = w + ((e - w) * i) / 24
        const y = s + ((n - s) * k) / 24
        if (!inside(x, y)) continue
        const wide = Math.cos(y * RAD)
        const far = ring.reduce((min, p) => Math.min(min, Math.hypot((p[0] - x) * wide, p[1] - y)), Infinity)
        if (far > best.far) best = { far, at: [x, y] }
      }
    const [x, y] = best.at
    box = [x - (e - w) / 12, y - (n - s) / 12, x + (e - w) / 12, y + (n - s) / 12]
  }
  return best.at.map((v) => Math.round(v * 100) / 100)
}

const inBox = (ring) => ring.every(([x, y]) => x > BOX.w && x < 180 && y > BOX.s && y < BOX.n) && ring.some(([x]) => x < BOX.e)
const used = new Map() // old arc number -> new arc number
const renumber = (i) => {
  const old = i < 0 ? ~i : i
  if (!used.has(old)) used.set(old, used.size)
  return i < 0 ? ~used.get(old) : used.get(old)
}

const geometries = []
for (const g of atlas.objects.countries.geometries) {
  const cc = CODES[g.id] ?? CODES[Number(g.id)] ?? (g.properties.name === 'Kosovo' ? 'XK' : undefined)
  if (!cc || !g.type) continue
  const polygons = (g.type === 'Polygon' ? [g.arcs] : g.arcs).filter((p) => {
    const ring = ringOf(p[0])
    return inBox(ring) && (areaKm2(ring) >= SMALLEST_ISLAND_KM2 || p[0].some((i) => users.get(i < 0 ? ~i : i) > 1))
  })
  if (!polygons.length) continue
  const largest = polygons.map((p) => ringOf(p[0])).reduce((a, b) => (areaKm2(b) > areaKm2(a) ? b : a))
  geometries.push({
    type: 'MultiPolygon',
    // The islands of Aaland follow the rules of Finland and need no sign of their own.
    properties: cc === 'AX' ? { cc: 'FI' } : { cc, at: middle(simplify([...largest, largest[0]], 2)) },
    arcs: polygons.map((p) => p.map((ring) => ring.map(renumber))),
  })
}

const STEP = 0.0005 // degrees, about 50 metres
const arcs = [...used.keys()].map((old) => {
  const line = simplify(positions(old), detail(old))
  let x = 0
  let y = 0
  return line.map(([lon, lat]) => {
    const nx = Math.round((lon - BOX.w) / STEP)
    const ny = Math.round((lat - BOX.s) / STEP)
    const step = [nx - x, ny - y]
    x = nx
    y = ny
    return step
  }).filter(([dx, dy], i) => i === 0 || dx || dy)
})
const out = { type: 'Topology', transform: { scale: [STEP, STEP], translate: [BOX.w, BOX.s] }, objects: { countries: { type: 'GeometryCollection', geometries } }, arcs }
writeFileSync('src/data/borders.json', JSON.stringify(out) + '\n')
console.log(geometries.length, 'countries,', arcs.length, 'arcs,', arcs.reduce((n, a) => n + a.length, 0), 'points,', JSON.stringify(out).length, 'bytes')
console.log('codes:', geometries.map((g) => g.properties.cc).sort().join(' '))
