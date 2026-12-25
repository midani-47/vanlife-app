/**
 * Trips and places travel inside the link itself: no account, no server. The
 * part of a web address after the # is never sent anywhere.
 */
import type { LatLon, Line } from './geo'
import type { Stop, Trip } from './trip'

async function pump(data: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(through as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
  return new Uint8Array(await new Response(stream as unknown as BodyInit).arrayBuffer())
}

export async function pack(value: unknown): Promise<string> {
  const small = await pump(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('deflate-raw'))
  let text = ''
  for (const b of small) text += String.fromCharCode(b)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function unpack(text: string): Promise<unknown> {
  if (text.length > 60_000) throw new Error('This link is too long to be one of ours.')
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const data = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(await pump(data, new DecompressionStream('deflate-raw'))))
}

export const newId = () => Math.random().toString(36).slice(2, 10)

type SharedStop = [name: string, lat: number, lon: number, nights: number, spot: string, tanks: number]
type SharedTrip = { v: 1; n: string; d: string; h: string; s: SharedStop[]; o: number; m: number }

export function tripToShare(t: Trip): SharedTrip {
  return {
    v: 1, n: t.name, d: t.start, h: t.depart, o: (t.avoidTolls ? 1 : 0) + (t.avoidMotorways ? 2 : 0), m: t.maxHours,
    s: t.stops.map((s) => [
      s.name, Number(s.lat.toFixed(5)), Number(s.lon.toFixed(5)), s.nights, s.spot ?? '', (s.water ? 1 : 0) + (s.dump ? 2 : 0),
    ]),
  }
}

const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
const number = (x: unknown, min: number, max: number, fallback: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback

/** Reads a trip from a link. Anybody can write a link, so every field is checked. */
export function tripFromShare(data: unknown): Trip | null {
  const d = data as Partial<SharedTrip> | null
  if (!d || typeof d !== 'object' || d.v !== 1 || !Array.isArray(d.s)) return null
  const stops: Stop[] = []
  for (const row of d.s.slice(0, 60) as unknown[]) {
    if (!Array.isArray(row)) return null
    const lat = number(row[1], -90, 90, NaN)
    const lon = number(row[2], -180, 180, NaN)
    if (Number.isNaN(lat) || Number.isNaN(lon)) return null
    const spot = text(row[4], 20)
    const tanks = number(row[5], 0, 3, 0)
    stops.push({
      key: newId(), name: text(row[0], 80) || 'Stop', lat, lon, nights: Math.round(number(row[3], 0, 60, 1)),
      ...(/^[nwr]\d+$/.test(spot) ? { spot } : {}),
      ...(tanks & 1 ? { water: true } : {}),
      ...(tanks & 2 ? { dump: true } : {}),
    })
  }
  const options = number(d.o, 0, 3, 0)
  const start = text(d.d, 10)
  const depart = text(d.h, 5)
  return {
    id: newId(), name: text(d.n, 80) || 'Shared trip', stops,
    start: /^\d{4}-\d\d-\d\d$/.test(start) ? start : today(),
    depart: /^\d\d:\d\d$/.test(depart) ? depart : '10:00',
    avoidTolls: Boolean(options & 1), avoidMotorways: Boolean(options & 2), maxHours: number(d.m, 1, 14, 4),
  }
}

export function today(plusDays = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + plusDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Links that open a place in the navigation app people already use. */
export const navigation = {
  google: (p: LatLon) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&travelmode=driving`,
  apple: (p: LatLon) => `https://maps.apple.com/?daddr=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&dirflg=d`,
  other: (p: LatLon, name = '') => {
    const at = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`
    return `geo:${at}?q=${at}${name ? `(${encodeURIComponent(name)})` : ''}`
  },
}

/** The whole trip in Google Maps, which takes at most nine stops between start and end. */
export function googleTrip(stops: Stop[]): string | null {
  if (stops.length < 2 || stops.length > 11) return null
  const at = (s: Stop) => `${s.lat.toFixed(5)},${s.lon.toFixed(5)}`
  const between = stops.slice(1, -1).map(at).join('|')
  return (
    `https://www.google.com/maps/dir/?api=1&origin=${at(stops[0])}&destination=${at(stops[stops.length - 1])}&travelmode=driving` +
    (between ? `&waypoints=${encodeURIComponent(between)}` : '')
  )
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** GPX, the format every navigation device and hiking app reads. */
export function toGpx(name: string, stops: Stop[], lines: Line[]): string {
  const points = stops.map((s) => {
    const nights = `${s.nights} night${s.nights === 1 ? '' : 's'}`
    return ` <wpt lat="${s.lat.toFixed(6)}" lon="${s.lon.toFixed(6)}"><name>${xml(s.name)}</name><desc>${nights}</desc></wpt>`
  })
  const segments = lines.map((l) => {
    const track = l.map(([lon, lat]) => `   <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"/>`)
    return ['  <trkseg>', ...track, '  </trkseg>'].join('\n')
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Vanlife" xmlns="http://www.topografix.com/GPX/1/1">',
    ` <metadata><name>${xml(name)}</name></metadata>`,
    ...points,
    ` <trk><name>${xml(name)}</name>`,
    ...segments,
    ' </trk>',
    '</gpx>',
    '',
  ].join('\n')
}

export function saveFile(name: string, content: string | Blob, type = 'application/octet-stream'): void {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type }) : content)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
