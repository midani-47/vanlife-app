/** A trip: stops with nights, the drive between them, and what to look out for. */
import { LineIndex, distanceKm, lineBounds, tileOf, type Bounds, type LatLon, type Line } from './geo'
import type { Leg } from './route'
import { DATA_ZOOM, fact, limitsIn, servicesIn, spotsIn, type Limit, type Service, type SleepKind, type Spot } from './spots'
import { TOILET_USE, GREY_SHARE } from './stay'
import { sunPosition, sunTimes } from './sun'
import { fit, tooLow, type Levels, type Van } from './van'
import { atClock, offsetAt, zoneOf } from './zones'

export type Stop = LatLon & {
  key: string
  name: string
  nights: number
  /** OpenStreetMap id if the stop is a known place to sleep. */
  spot?: string
  kind?: SleepKind
  /** Tanks can be filled (water) and emptied (dump) right there. */
  water?: boolean
  dump?: boolean
}
export type Trip = {
  id: string
  name: string
  /** First day as yyyy-mm-dd and the usual time to set off as hh:mm. */
  start: string
  depart: string
  stops: Stop[]
  avoidTolls: boolean
  avoidMotorways: boolean
  /** Longest drive in a day that still feels like a holiday, in hours. */
  maxHours: number
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** A quarter of an hour of rest for every two hours of driving. */
export const withBreaks = (hours: number) => hours * 1.125

export type Moment = {
  arrive: number | null
  leave: number | null
  /** The sunset before a night arrival, otherwise the one of that day. */
  sunset: number | null
  afterDark: boolean
  /** Whose clock counts at this stop, and how many hours it is ahead of the last one. */
  zone?: string
  shift: number
}

const NOWHEN: Moment = { arrive: null, leave: null, sunset: null, afterDark: false, shift: 0 }
/** Height of the sun, in degrees, below which you need a torch: about half an hour after sunset. */
const DARK = -5
/** Who arrives before five in the morning still sleeps "that" night. */
const NIGHT_ENDS = 5 * HOUR

/** When you arrive and leave. "Set off at 10:00" means ten o'clock local time at every stop. */
export function timeline(trip: Trip, legs: (Leg | undefined)[]): Moment[] {
  const [year, month, date] = trip.start.split('-').map(Number)
  const [h, m] = trip.depart.split(':').map(Number)
  const first = Date.UTC(year, month - 1, date) / DAY
  if (Number.isNaN(first)) return trip.stops.map(() => NOWHEN)
  const zones = trip.stops.map(zoneOf)
  const morning = (day: number, zone?: string) => atClock(day * DAY + h * HOUR + m * 60_000, zone)
  const dayOf = (t: number, zone?: string) => Math.floor((t + offsetAt(t, zone)) / DAY)
  let leave: number | null = morning(first + (trip.stops[0]?.nights ?? 0), zones[0])
  const out: Moment[] = [{ ...NOWHEN, leave, zone: zones[0] }]
  for (let i = 1; i < trip.stops.length; i++) {
    const leg = legs[i - 1]
    const zone = zones[i]
    if (!leg || leave === null) {
      leave = null
      out.push(NOWHEN)
      continue
    }
    const arrive: number = leave + withBreaks(leg.hours) * HOUR
    const stop = trip.stops[i]
    const sun = sunTimes(arrive, stop)
    const early = sun.rise !== null && arrive < sun.rise
    leave = stop.nights ? morning(dayOf(arrive - NIGHT_ENDS, zone) + stop.nights, zone) : arrive + HOUR
    out.push({
      arrive, leave, zone,
      sunset: early ? sunTimes(arrive - DAY / 2, stop).set : sun.set,
      afterDark: stop.nights > 0 && sunPosition(arrive, stop).altitude < DARK,
      shift: (offsetAt(arrive, zone) - offsetAt(arrive, zones[i - 1])) / HOUR,
    })
  }
  return out
}

export type Totals = { km: number; hours: number; nights: number; fuel: number; cost: number }

export function totals(trip: Trip, legs: (Leg | undefined)[], van: Van): Totals {
  const km = legs.reduce((sum, l) => sum + (l?.km ?? 0), 0)
  const fuel = (km * van.consumption) / 100
  return {
    km, fuel,
    hours: legs.reduce((sum, l) => sum + (l?.hours ?? 0), 0),
    nights: trip.stops.reduce((sum, s) => sum + s.nights, 0),
    cost: fuel * van.fuelPrice,
  }
}

/** Cuts a long line into boxes one data tile wide, so that only useful tiles are loaded. */
function boxesAlong(line: Line, marginKm: number): Bounds[] {
  const boxes: Bounds[] = []
  let part: Line = []
  let current = ''
  const close = () => {
    if (!part.length) return
    const b = lineBounds(part)
    const lat = marginKm / 111
    const lon = lat / Math.max(0.1, Math.cos((((b.s + b.n) / 2) * Math.PI) / 180))
    boxes.push({ w: b.w - lon, e: b.e + lon, s: b.s - lat, n: b.n + lat })
  }
  for (const p of line) {
    const t = tileOf(p[1], p[0], DATA_ZOOM)
    const name = `${t.x}-${t.y}`
    if (name !== current) {
      close()
      part = part.length ? [part[part.length - 1]] : []
      current = name
    }
    part.push(p)
  }
  close()
  return boxes
}

async function along<T extends { id: string }>(line: Line, km: number, load: (b: Bounds) => Promise<T[]>): Promise<T[]> {
  const lists = await Promise.all(boxesAlong(line, km).map(load))
  return [...new Map(lists.flat().map((x) => [x.id, x])).values()]
}

export type OnRoute<T> = T & { atKm: number; offKm: number }

function onRoute<T extends LatLon>(index: LineIndex, list: T[], km: number): OnRoute<T>[] {
  const out: OnRoute<T>[] = []
  for (const x of list) {
    const hit = index.near(x, km)
    if (hit) out.push({ ...x, ...hit })
  }
  return out.sort((a, b) => a.atKm - b.atKm)
}

export type Bridge = Limit & { atKm: number; low: boolean }

/** A single point, such as a height bar, has no direction. */
const POINT_KM = 0.004

/**
 * Height limits the route really drives through. A limit counts if the piece
 * of road that carries it runs along the route; a low road that only crosses
 * under or over the route does not.
 */
export function bridgesOn(index: LineIndex, limits: Limit[], van: Van): Bridge[] {
  const out: Bridge[] = []
  for (const l of limits) {
    if (l.height >= van.height + 40) continue
    const length = distanceKm(l.a, l.b)
    const reach = length < POINT_KM ? 0.005 : 0.015
    const a = index.near(l.a, reach)
    const b = a && index.near(l.b, reach)
    if (!a || !b) continue
    if (length >= POINT_KM && Math.abs(a.atKm - b.atKm) < length * 0.7) continue
    out.push({ ...l, atKm: Math.min(a.atKm, b.atKm), low: tooLow(van, l.height) })
  }
  out.sort((x, y) => x.atKm - y.atKm)
  // One bridge is often split into several pieces of road.
  return out.filter((x, i) => i === 0 || x.height !== out[i - 1].height || x.atKm - out[i - 1].atKm > 0.2)
}

export type LegInfo = { bridges: Bridge[]; services: OnRoute<Service>[]; sleep: OnRoute<Spot>[] }

/** Everything worth knowing along one leg. */
export async function inspectLeg(leg: Leg, van: Van, date: Date): Promise<LegInfo> {
  const index = new LineIndex(leg.line)
  const [limits, services, spots] = await Promise.all([
    along(leg.line, 0.1, limitsIn),
    along(leg.line, 3, servicesIn),
    along(leg.line, 8, spotsIn),
  ])
  const usable = spots.filter((s) => {
    if (s.kind === 'services') return false
    const f = fit(van, s, date)
    return f.ok && f.open !== 'closed'
  })
  return {
    bridges: bridgesOn(index, limits, van),
    services: onRoute(index, services.filter((s) => s.kind === 'dump' || s.kind === 'water' || s.kind === 'lpg'), 3),
    sleep: onRoute(index, usable, 8),
  }
}

/** Good places to break a drive that is longer than you like. */
export function breakLeg(leg: Leg, info: LegInfo, maxHours: number): OnRoute<Spot>[] {
  if (leg.hours <= maxHours) return []
  const to = (leg.km * maxHours) / leg.hours
  const from = to * 0.55
  // Lower is better: near the road, a real stopover, free, named, not too early.
  const score = (s: OnRoute<Spot>) =>
    s.offKm * 1.5 +
    (s.kind === 'stopover' ? 0 : s.kind === 'campsite' ? 2 : 4) +
    (fact(s, 'fee') === false ? -1 : 0) +
    (fact(s, 'dump') ? -1 : 0) +
    (s.name ? -1 : 0) +
    ((to - s.atKm) / leg.km) * 12
  return info.sleep
    .filter((s) => s.atKm >= from && s.atKm <= to)
    .sort((a, b) => score(a) - score(b))
    .slice(0, 3)
}

export type Tank = 'fresh' | 'grey' | 'toilet'
export type TankStop = {
  leg: number
  /** The tanks that will not last through the next stay. */
  why: Tank[]
  place: OnRoute<Service> | null
}

/**
 * Where to empty and fill: as late as possible, but before a tank is full or
 * empty. Stops that have their own water or dump point count as well.
 */
export function tankStops(
  trip: Trip,
  infos: (LegInfo | undefined)[],
  legs: (Leg | undefined)[],
  van: Van,
  levels: Levels,
): TankStop[] {
  const size: Record<Tank, number> = { fresh: van.freshLitres, grey: van.greyLitres, toilet: van.toiletLitres }
  const daily: Record<Tank, number> = {
    fresh: van.people * van.waterPerDay,
    grey: van.people * van.waterPerDay * GREY_SHARE,
    toilet: van.people * TOILET_USE[van.toilet],
  }
  /** Litres that are left (fresh) or that still fit in (grey, toilet). */
  const room: Record<Tank, number> = {
    fresh: size.fresh * levels.fresh,
    grey: size.grey * (1 - levels.grey),
    toilet: size.toilet * (1 - levels.toilet),
  }
  const tanks = (['fresh', 'grey', 'toilet'] as const).filter((t) => size[t] > 0 && daily[t] > 0)
  const canReset = (stop: Stop, t: Tank) => Boolean(t === 'fresh' ? stop.water : stop.dump)
  const stayAt = (stop: Stop) => {
    for (const t of tanks) room[t] = canReset(stop, t) ? size[t] : room[t] - daily[t] * stop.nights
  }

  const out: TankStop[] = []
  if (trip.stops[0]) stayAt(trip.stops[0])
  for (let i = 0; i < trip.stops.length - 1; i++) {
    const next = trip.stops[i + 1]
    const short = tanks.filter((t) => !canReset(next, t) && room[t] < daily[t] * next.nights)
    if (short.length) {
      const kinds = short.some((t) => t !== 'fresh') ? ['dump'] : ['water', 'dump']
      const leg = legs[i]
      const effort = (s: OnRoute<Service>) => s.offKm * 4 + ((leg?.km ?? 0) - s.atKm) * 0.03
      const [best] = (infos[i]?.services ?? []).filter((s) => kinds.includes(s.kind)).sort((a, b) => effort(a) - effort(b))
      out.push({ leg: i, why: short, place: best ?? null })
      for (const t of tanks) room[t] = size[t]
    }
    stayAt(next)
  }
  return out
}
