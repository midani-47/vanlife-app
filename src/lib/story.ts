/**
 * Turns journal entries into one web page that needs nothing else: words,
 * photos, letters and a small map are all inside one file. Whoever gets it
 * needs neither this app nor an account nor a connection.
 */
import type { Entry } from '../state/store'
import { borderShapes, countryName } from './countries'
import { plural } from './format'
import type { LatLon } from './geo'

// ---- Which entries belong together, and what to call them -------------------

/** The oldest first. New entries are put in front of the list, so on the same day the last one of the list came first. */
const inOrder = (list: Entry[]) => [...list].reverse().sort((a, b) => a.date.localeCompare(b.date))
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000

/** The journeys in a journal, the newest first. After five days without an entry a new one begins. */
export function journeys(list: Entry[]): Entry[][] {
  const out: Entry[][] = []
  for (const e of inOrder(list)) {
    const last = out.at(-1)
    if (last && daysBetween(last.at(-1)!.date, e.date) < 5) last.push(e)
    else out.push([e])
  }
  return out.reverse()
}

const write = (iso: string, parts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...parts, timeZone: 'UTC' }).format(Date.parse(iso))
const FULL = { month: 'long', year: 'numeric' } as const

/** "2 to 8 October 2026". The first date only says what differs from the second. */
export function dateSpan(from: string, to: string, days = true): string {
  const day = days ? ({ day: 'numeric' } as const) : {}
  const end = write(to, { ...day, ...FULL })
  if (from === to || (!days && from.slice(0, 7) === to.slice(0, 7))) return end
  const start = from.slice(0, 7) === to.slice(0, 7) ? day : from.slice(0, 4) === to.slice(0, 4) ? { ...day, month: 'long' as const } : { ...day, ...FULL }
  return `${write(from, start)} to ${end}`
}

const ends = (entries: Entry[]) => {
  const dates = entries.map((e) => e.date).sort()
  return [dates[0], dates[dates.length - 1]] as const
}
const landsOf = (entries: Entry[]) => [...new Set(inOrder(entries).flatMap((e) => (e.place?.cc ? [countryName(e.place.cc)] : [])))]
const together = (names: string[]) => new Intl.ListFormat('en-GB').format(names)

/** "Slovenia and Croatia, October 2026": a title to start with. */
export function suggestTitle(entries: Entry[]): string {
  if (!entries.length) return ''
  const names = landsOf(entries)
  const where = names.length > 3 ? `${names.length} countries` : together(names) || 'Van journal'
  return `${where}, ${dateSpan(...ends(entries), false)}`
}

export const fileName = (title: string) =>
  (title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '') || 'van-journal') + '.html'

// ---- The map ----------------------------------------------------------------

export type Stop = LatLon & { number: number; name: string; cc: string | null }

/**
 * Numbers the places in the order of the visit. A place that comes again keeps
 * its number.
 *
 * Positions are rounded to about two kilometres first: the page names the
 * towns, but nobody should be able to read the exact spot out of the file.
 */
export function stopsOf(entries: Entry[]): Map<string, Stop> {
  const rough = (x: number) => Number((Math.round(x / 0.02) * 0.02).toFixed(2))
  const known = new Map<string, Stop>()
  const byEntry = new Map<string, Stop>()
  for (const e of inOrder(entries)) {
    if (!e.place) continue
    const at = { lat: rough(e.place.lat), lon: rough(e.place.lon) }
    const key = `${at.lat},${at.lon}`
    if (!known.has(key)) known.set(key, { ...at, number: known.size + 1, name: e.place.name, cc: e.place.cc })
    byEntry.set(e.id, known.get(key)!)
  }
  return byEntry
}

const escape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

type Point = [x: number, y: number]

/** Cuts a closed outline at the frame of the picture, side by side (Sutherland-Hodgman), and leaves out steps too small to see. */
function outline(points: Point[], width: number, height: number): Point[] {
  const sides = [[0, -9, 1], [0, width + 9, -1], [1, -9, 1], [1, height + 9, -1]] as const
  for (const [axis, limit, sign] of sides) {
    const inside = (p: Point) => (p[axis] - limit) * sign >= 0
    points = points.flatMap((p, i) => {
      const before = points.at(i - 1)!
      if (inside(p) === inside(before)) return inside(p) ? [p] : []
      const f = (limit - before[axis]) / (p[axis] - before[axis])
      const cut: Point = [before[0] + (p[0] - before[0]) * f, before[1] + (p[1] - before[1]) * f]
      return inside(p) ? [cut, p] : [cut]
    })
  }
  const kept: Point[] = []
  for (const p of points) if (!kept.length || Math.hypot(p[0] - kept.at(-1)![0], p[1] - kept.at(-1)![1]) > 0.9) kept.push(p)
  return kept.length > 2 ? kept : []
}

const line = (points: Point[]) => `M${points.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`

/** Points inside a country, the one with the most room around it first: that is where its name goes. */
function roomiest(rings: Point[][], width: number, height: number): Point[] {
  const found: { at: Point; room: number }[] = []
  for (let x = 20; x < width; x += 20) {
    for (let y = 20; y < height; y += 20) {
      let inside = false
      let room = Infinity
      for (const ring of rings) {
        ring.forEach(([ax, ay], i) => {
          const [bx, by] = ring.at(i - 1)!
          if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
          const f = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)))
          room = Math.min(room, Math.hypot(ax + (bx - ax) * f - x, ay + (by - ay) * f - y))
        })
      }
      if (inside && room > 18) found.push({ at: [x, y], room })
    }
  }
  return found.sort((a, b) => b.room - a.room).map((f) => f.at)
}

/** Mercator, the projection of all web maps, in the same unit as degrees of longitude. */
const north = (lat: number) => Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * (180 / Math.PI)

/** [1, 2, 3, 5] -> "1-3, 5" */
const ranges = (numbers: number[]) =>
  numbers.reduce<number[][]>((all, n) => (all.at(-1)?.at(-1) === n - 1 ? all.at(-1)!.push(n) : all.push([n]), all), [])
    .map((r) => (r.length > 1 ? `${r[0]}-${r.at(-1)}` : r[0])).join(', ')

/** The countries, the way from stop to stop, and the stops with their numbers, as a drawing (SVG). */
export function storyMap(visits: Stop[], width: number, height: number): string {
  // The app only knows the borders in and around Europe.
  if (!visits.length || visits.some((v) => v.lon < -31 || v.lon > 49 || v.lat < 27 || v.lat > 81)) return ''
  const [w, e] = [Math.min(...visits.map((v) => v.lon)), Math.max(...visits.map((v) => v.lon))]
  const [s, n] = [north(Math.min(...visits.map((v) => v.lat))), north(Math.max(...visits.map((v) => v.lat)))]
  // Everything fits with room for the names, and even a weekend trip shows some 230 km from top to bottom: without a border or a coast nobody knows where it is.
  const scale = Math.min((width * 0.72) / (e - w || 1), (height * 0.76) / (n - s || 1), height / 3)
  const spot = (lon: number, lat: number): Point => [width / 2 + (lon - (w + e) / 2) * scale, height / 2 - (north(lat) - (s + n) / 2) * scale]

  const visited = new Set(visits.map((v) => v.cc))
  const countries = borderShapes.features
    .map((f) => ({ cc: f.properties.cc, rings: f.geometry.coordinates.flat().map((ring) => outline(ring.map(([lon, lat]) => spot(lon, lat)), width, height)).filter((r) => r.length) }))
    .filter((c) => c.rings.length)
  const land = countries.map((c) => `<path class="${visited.has(c.cc) ? 'seen' : 'land'}" d="${c.rings.map((r) => line(r) + 'Z').join('')}"/>`)
  const way = visits.map((v) => spot(v.lon, v.lat))

  // Stops that would cover each other share one pin.
  const pins: { x: number; y: number; numbers: number[]; name: string }[] = []
  for (const v of new Set(visits)) {
    const [x, y] = spot(v.lon, v.lat)
    const near = pins.find((p) => Math.hypot(p.x - x, p.y - y) < 25)
    if (near) near.numbers.push(v.number)
    else pins.push({ x, y, numbers: [v.number], name: v.name })
  }
  // Names keep clear of the pins, the way and each other. If there is no room for one, it is left out.
  type Box = [x: number, y: number, w: number, h: number]
  const taken: Box[] = way.slice(1).flatMap(([bx, by], i) => {
    const [ax, ay] = way[i]
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 8)
    return Array.from({ length: steps }, (_, k): Box => [ax + ((bx - ax) * k) / steps - 3, ay + ((by - ay) * k) / steps - 3, 6, 6])
  })
  const place = (options: Box[]) => {
    const free = options.find(([x, y, w, h]) => x > 5 && y > 5 && x + w < width - 5 && y + h < height - 5 && !taken.some((t) => x < t[0] + t[2] && t[0] < x + w && y < t[1] + t[3] && t[1] < y + h))
    if (free) taken.push(free)
    return free
  }
  const signs = pins.map((p) => {
    const text = ranges(p.numbers)
    const wide = Math.max(24, 11 + text.length * 7.5)
    taken.push([p.x - wide / 2 - 2, p.y - 14, wide + 4, 28])
    return { ...p, text, wide }
  })
  const drawnPins = signs.map((p) => `<g class="pin"><rect x="${(p.x - p.wide / 2).toFixed(1)}" y="${(p.y - 12).toFixed(1)}" width="${p.wide}" height="24" rx="12"/><text x="${p.x.toFixed(1)}" y="${(p.y + 5).toFixed(1)}">${p.text}</text></g>`)
  const label = (kind: string, text: string, size: number, options: (w: number) => Box[]) => {
    const wide = text.length * size
    const box = place(options(wide))
    return box ? `<text class="${kind}" x="${(box[0] + wide / 2).toFixed(1)}" y="${(box[1] + 13).toFixed(1)}">${escape(text)}</text>` : ''
  }
  const names = signs.map((p) => label('name', p.name, 7.6, (w) => {
    const side = p.wide / 2 + 3
    // Right, left, below, above, and then the four corners.
    return [[side, -8], [-side - w, -8], [-w / 2, 15], [-w / 2, -31], [6, 14], [6, -30], [-6 - w, 14], [-6 - w, -30]].map(([dx, dy]) => [p.x + dx, p.y + dy, w, 16])
  }))
  const lands = countries.map((c) => label('country', countryName(c.cc), 8.6, (w) => roomiest(c.rings, width, height).map(([x, y]) => [x - w / 2, y - 8, w, 16])))
  const spoken = `Map of the journey: ${[...new Set(visits)].map((v) => `${v.number} ${v.name}`).join(', ')}`
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(spoken)}">${land.join('')}<path class="way" d="${line(way)}"/><path class="dash" d="${line(way)}"/>${lands.join('')}${drawnPins.join('')}${names.join('')}</svg>`
}

// ---- The page ---------------------------------------------------------------

export type Picture = { url: string; width: number; height: number }

const CSS = `
:root{color-scheme:light dark;--paper:#fff;--ink:#16181b;--soft:#50565d;--link:#0a5aa8;--sea:#c9dfec;--land:#f3f4f1;--seen:#fdeab0;--border:#9b96a0;--road:#2a2d31;--dash:#fff;--row:190px}
@media(prefers-color-scheme:dark){:root{--paper:#1d1f22;--ink:#f1f3f4;--soft:#a9b0b7;--link:#86bdf3;--sea:#11222e;--land:#2b2e31;--seen:#54491f;--border:#7b7580;--road:#dfe3e6;--dash:#2a2d31}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:400 18px/1.6 Barlow,system-ui,sans-serif;-webkit-text-size-adjust:100%;print-color-adjust:exact;-webkit-print-color-adjust:exact}
header,main,footer{max-width:900px;margin:0 auto;padding:0 20px}
h1,h2,.town,.number,svg text{font-family:"Barlow Semi Condensed","Arial Narrow",sans-serif;font-weight:600}
h1{font-size:clamp(2.1rem,7vw,3.5rem);line-height:1.08;margin:44px 0 12px;text-wrap:balance}
h2{font-size:1.6rem;line-height:1.2;margin:12px 0 6px;text-wrap:balance}
p{margin:0 0 .8em;max-width:38em;text-wrap:pretty}
header p{display:flex;flex-wrap:wrap;gap:0 26px;color:var(--soft);max-width:none;margin:0 0 20px}
svg{display:block;width:100%;height:auto;background:var(--sea);border-radius:10px}
.wide{display:none}
.land,.seen{fill:var(--land);stroke:var(--border);stroke-width:1;fill-rule:evenodd}.seen{fill:var(--seen)}
.way,.dash{fill:none;stroke:var(--road);stroke-width:6;stroke-linecap:round;stroke-linejoin:round}.dash{stroke:var(--dash);stroke-width:1.2;stroke-linecap:butt;stroke-dasharray:7 5}
.pin rect{fill:#ffcb05;stroke:#16181b;stroke-width:2}.pin text{fill:#16181b;font-size:15px;text-anchor:middle}
.name{font-size:16px;fill:var(--ink);text-anchor:middle;paint-order:stroke;stroke:var(--paper);stroke-opacity:.85;stroke-width:4px;stroke-linejoin:round}
.country{font-size:13px;fill:var(--soft);text-anchor:middle;letter-spacing:.06em}
main{position:relative;margin-top:40px}
main::before{content:"";position:absolute;inset:0 auto 0 20px;width:18px;border-radius:9px;background:repeating-linear-gradient(var(--dash) 0 14px,transparent 14px 26px) center/2px 100% no-repeat,var(--road)}
article{position:relative;padding:0 0 52px 40px}
article:last-child{padding-bottom:20px}
.number{position:absolute;left:-5px;min-width:28px;height:28px;padding:0 6px;border-radius:14px;background:#ffcb05;color:#16181b;box-shadow:inset 0 0 0 2px #16181b;font-size:16px;line-height:28px;text-align:center;margin-top:5px}
.town{display:inline-block;background:#ffcb05;color:#16181b;font-size:1.3rem;line-height:1.15;padding:.36em .8em .4em;border-radius:.42em;box-shadow:inset 0 0 0 2px #ffcb05,inset 0 0 0 4px #16181b;overflow-wrap:anywhere;margin:0 12px 6px 0;vertical-align:middle}
.when{color:var(--soft)}
.photos{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;position:relative;margin:16px 0 0 -40px}
.photos img{display:block;flex:var(--r) 1 calc(var(--r)*var(--row));min-width:0;max-width:min(100%,calc(var(--r)*620px));height:auto;border-radius:8px}
footer{margin-top:30px;padding-bottom:40px;color:var(--soft);font-size:15px}
a{color:var(--link)}
@media(min-width:760px){:root{--row:260px}.narrow{display:none}.wide{display:block}h1{margin-top:64px}article{padding-left:56px}.photos{margin-left:0}main::before{width:20px;border-radius:10px}.number{left:-4px}}
@media print{.head,h2{break-after:avoid}.photos img,svg{break-inside:avoid}article{padding-bottom:28px}h1{margin-top:0}.narrow{display:none}.wide{display:block}}
`

/** An empty line starts a new paragraph, a single line break stays one. */
const paragraphs = (text: string) => text.trim().split(/\n\s*\n/).filter(Boolean).map((t) => `<p>${escape(t).replace(/\n/g, '<br>')}</p>`).join('')

export function storyPage({ title, entries, photos, fonts, home }: {
  title: string
  entries: Entry[]
  /** The pictures by the id of the photo, as data: addresses. */
  photos: Map<string, Picture>
  /** The @font-face rules, with the letters inside. */
  fonts: string
  /** Where this app lives, for the line at the end. */
  home: string
}): string {
  const list = inOrder(entries)
  const stops = stopsOf(list)
  const visits = list.flatMap((e) => stops.get(e.id) ?? []).filter((s, i, all) => s !== all[i - 1])
  const nights = list.filter((e) => e.slept).length
  const names = landsOf(list)
  const facts = [dateSpan(...ends(list))]
  if (nights) facts.push(`${plural(nights, 'night')} in the van`)
  if (names.some((n) => !title.includes(n))) facts.push(names.join(', '))
  const map = [['narrow', 390, 330], ['wide', 900, 440]].map(([kind, w, h]) => {
    const drawing = storyMap(visits, w as number, h as number)
    return drawing && `<div class="${kind}">${drawing}</div>`
  })
  const articles = list.map((e) => {
    const stop = stops.get(e.id)
    const pictures = e.photos.flatMap((p) => photos.get(p.id) ?? [])
    return (
      `<article><div class="head">${stop ? `<span class="number">${stop.number}</span><span class="town">${escape(e.place!.name)}</span>` : ''}` +
      `<span class="when">${write(e.date, { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>` +
      (e.title ? `<h2>${escape(e.title)}</h2>` : '') + paragraphs(e.text) +
      (pictures.length ? `<div class="photos">${pictures.map((p) => `<img src="${p.url}" alt="${escape(e.place ? `Photo, ${e.place.name}` : 'Photo')}" width="${p.width}" height="${p.height}" style="--r:${(p.width / p.height).toFixed(3)}">`).join('')}</div>` : '') +
      '</article>'
    )
  })
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>${fonts}${CSS}</style></head>` +
    `<body><header><h1>${escape(title)}</h1><p>${facts.map((f) => `<span>${escape(f)}</span>`).join(' ')}</p>${map.join('')}</header><main>${articles.join('')}</main>` +
    `<footer>${map[0] ? 'Map: Natural Earth. ' : ''}Written with <a href="${escape(home)}" target="_blank" rel="noopener">Vanlife</a>, a free map for campervans.</footer></body></html>`
  )
}
