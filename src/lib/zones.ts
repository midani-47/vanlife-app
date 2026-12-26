/**
 * What the clock says at a place. A trip uses the local time of every stop, no
 * matter where it is planned: ten o'clock in Athens is nine o'clock in Vienna.
 */
import { countryAt } from './countries'
import type { LatLon } from './geo'

/** Countries that share a clock, in winter and in summer. */
const CLOCKS: Record<string, string> = {
  'Europe/London': 'GB GB-SCT GB-NIR IE PT GG JE IM FO',
  'Atlantic/Reykjavik': 'IS',
  'Europe/Berlin': 'AD AL AT BA BE CH CZ DE DK ES FR HR HU IT LI LU MC ME MK MT NL NO PL RS SE SI SK SM XK',
  'Europe/Athens': 'AX BG CY EE FI GR LT LV MD RO UA',
  'Europe/Istanbul': 'TR BY RU SY IQ',
  'Africa/Casablanca': 'MA',
  'Africa/Tunis': 'TN DZ',
  'Asia/Tbilisi': 'GE AM',
  'Asia/Beirut': 'LB',
  'Asia/Tehran': 'IR',
}
const ZONE = new Map(Object.entries(CLOCKS).flatMap(([zone, list]) => list.split(' ').map((cc) => [cc, zone] as const)))
const HOUR = 3_600_000

const known = new Map<string, string | undefined>()

/** The time zone of a place. "undefined" stands for the zone of this device. */
export function zoneOf(p: LatLon): string | undefined {
  const key = `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`
  if (!known.has(key)) known.set(key, find(p))
  return known.get(key)
}

function find(p: LatLon): string | undefined {
  const cc = countryAt(p)
  if (cc === 'ES' && p.lon < -12) return 'Europe/London' // the Canary Islands
  if (cc === 'PT' && p.lon < -24) return 'Atlantic/Azores'
  if (cc === 'RU' && p.lon < 23) return 'Europe/Kaliningrad'
  if (cc && ZONE.has(cc)) return ZONE.get(cc)
  // Outside Europe the sun gives a good guess: 15 degrees are one hour. If this
  // device is near, its own clock is better, because it knows about summer time.
  const bySun = Math.round(p.lon / 15)
  if (Math.abs(offsetAt(Date.now()) / HOUR - p.lon / 15) <= 2.5) return undefined
  return bySun ? `Etc/GMT${bySun > 0 ? '-' : '+'}${Math.abs(bySun)}` : 'UTC' // these names count backwards
}

const formats = new Map<string, Intl.DateTimeFormat>()

/**
 * A zone that this browser can calculate with. Countries found new zones now and
 * then (Coyhaique in Chile in 2025), and an older phone has never heard of them.
 * It then gets the same distance to UTC; only a change to summer time is missed.
 */
export function knownZone(name: string, secondsAhead: number): string | undefined {
  const behind = -secondsAhead / 3600 // "Etc/GMT+3" is three hours behind
  for (const zone of [name, `Etc/GMT${behind < 0 ? '' : '+'}${behind}`]) {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: zone })
      return zone
    } catch {
      // not known here
    }
  }
  return undefined // the zone of this device
}

/** How far the clock of a zone is ahead of UTC at a moment, in milliseconds. */
export function offsetAt(t: number, zone?: string): number {
  if (!zone) return -new Date(t).getTimezoneOffset() * 60_000
  let f = formats.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    formats.set(zone, f)
  }
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 60_000) * 60_000
}

/** The moment at which the clock of a zone shows a certain time, which is given as if it were UTC. */
export function atClock(shown: number, zone?: string): number {
  const guess = shown - offsetAt(shown, zone)
  return shown - offsetAt(guess, zone)
}
