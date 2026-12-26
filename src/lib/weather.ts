/** Hourly forecast from Open-Meteo and what it means for a night in a van. */
import { services } from '../config'
import { compassWord, type LatLon } from './geo'
import { sunPosition, sunTimes } from './sun'
import type { Van } from './van'
import { knownZone } from './zones'

export type Hour = {
  /** Start of the hour, milliseconds since 1970. */
  t: number
  temp: number
  rain: number
  /** Centimetres of fresh snow. */
  snow: number
  code: number
  wind: number
  gust: number
  /** Where the wind comes from, in degrees. */
  dir: number
  /** Sunlight on a flat roof, watts per square metre. */
  sun: number
}

export type Weather = LatLon & { hours: Hour[]; zone?: string; offset: number; fetched: number }

const FIELDS = [
  'temperature_2m', 'precipitation', 'snowfall', 'weather_code', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m',
  'shortwave_radiation',
]
const FRESH_FOR = 45 * 60_000
const memory = new Map<string, Promise<Weather>>()

export function getWeather(p: LatLon): Promise<Weather> {
  // One kilometre is precise enough, and it keeps the exact spot to yourself.
  const lat = p.lat.toFixed(2)
  const lon = p.lon.toFixed(2)
  const key = `${lat},${lon}`
  const known = memory.get(key)
  if (known) return known
  const promise = load(lat, lon)
  memory.set(key, promise)
  promise.then(
    () => setTimeout(() => memory.delete(key), FRESH_FOR),
    () => memory.delete(key),
  )
  return promise
}

/** The free service is sometimes busy for a moment, so it gets two more chances. */
async function ask(url: string): Promise<Response> {
  for (const pause of [800, 2500]) {
    const answer = await fetch(url)
    if (answer.status < 500) return answer
    await new Promise((r) => setTimeout(r, pause))
  }
  return fetch(url)
}

async function load(lat: string, lon: string): Promise<Weather> {
  const url =
    `${services().weather}/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${FIELDS.join()}` +
    '&forecast_days=14&timeformat=unixtime&timezone=auto'
  const answer = await ask(url)
  if (!answer.ok) throw new Error(`The weather service answered ${answer.status}`)
  return readWeather(await answer.json())
}

type Raw = {
  latitude: number
  longitude: number
  utc_offset_seconds: number
  timezone: string
  hourly: Record<string, (number | null)[]>
}

export function readWeather(raw: Raw): Weather {
  const h = raw.hourly
  const at = (name: string, i: number) => h[name]?.[i] ?? 0
  const hours: Hour[] = []
  for (let i = 0; i < h.time.length; i++) {
    if (h.temperature_2m[i] === null) continue // the last days are sometimes incomplete
    hours.push({
      t: at('time', i) * 1000,
      temp: at('temperature_2m', i),
      rain: at('precipitation', i),
      snow: at('snowfall', i),
      code: at('weather_code', i),
      wind: at('wind_speed_10m', i),
      gust: at('wind_gusts_10m', i),
      dir: at('wind_direction_10m', i),
      sun: at('shortwave_radiation', i),
    })
  }
  return { lat: raw.latitude, lon: raw.longitude, zone: knownZone(raw.timezone, raw.utc_offset_seconds), offset: raw.utc_offset_seconds, hours, fetched: Date.now() }
}

/** Stands in when no forecast can be loaded: two weeks without sun, and mild enough to need no heater. */
export function withoutForecast(from = Date.now()): Weather {
  const first = Math.floor(from / 3_600_000) * 3_600_000
  const hours = Array.from({ length: 14 * 24 }, (_, i) => ({ t: first + i * 3_600_000, temp: 19, rain: 0, snow: 0, code: 3, wind: 0, gust: 0, dir: 0, sun: 0 }))
  return { lat: 0, lon: 0, offset: -new Date(from).getTimezoneOffset() * 60, hours, fetched: from }
}

/** Hour of the day (0 to 23) at the place, not on the phone. */
export const localHour = (w: Pick<Weather, 'offset'>, t: number) => new Date(t + w.offset * 1000).getUTCHours()

export type Tip = { kind: 'cold' | 'wind' | 'rain' | 'snow' | 'heat' | 'storm' | 'sun'; text: string }

export type Night = {
  hours: Hour[]
  low: Hour
  gust: Hour
  rain: number
  snow: number
  /** Evening and morning sun; null in the polar summer and winter. */
  sunset: number | null
  sunrise: number | null
  sunriseDirection: string | null
  tips: Tip[]
}

/** The coming night: from 18:00 (or now, if later) until 09:00, local time. */
export function nightOf(w: Weather, from: number, van: Van, surface?: string): Night | null {
  const start = w.hours.findIndex((h) => {
    const l = localHour(w, h.t)
    return h.t + 3_600_000 > from && (l >= 18 || l < 5)
  })
  if (start < 0) return null
  let end = start
  while (end < w.hours.length - 1 && localHour(w, w.hours[end].t) !== 9) end++
  const hours = w.hours.slice(start, end + 1)
  if (hours.length < 3) return null
  const low = hours.reduce((a, b) => (b.temp < a.temp ? b : a))
  const gust = hours.reduce((a, b) => (b.gust > a.gust ? b : a))
  const rain = hours.reduce((sum, h) => sum + h.rain, 0)
  const snow = hours.reduce((sum, h) => sum + h.snow, 0)
  const evening = sunTimes(hours[0].t, w)
  const morning = sunTimes(hours[hours.length - 1].t, w)
  const direction = morning.rise === null ? null : compassWord(sunPosition(morning.rise, w).azimuth)
  return {
    hours, low, gust, rain, snow,
    sunset: evening.set, sunrise: morning.rise, sunriseDirection: direction,
    tips: tips({ low, gust, rain, snow, hours }, van, surface),
  }
}

const SOFT = /grass|ground|dirt|earth|mud|sand|unpaved/

function tips(n: Pick<Night, 'low' | 'gust' | 'rain' | 'snow' | 'hours'>, van: Van, surface?: string): Tip[] {
  const out: Tip[] = []
  const from = compassWord(n.gust.dir)
  if (n.hours.some((h) => h.code >= 95)) out.push({ kind: 'storm', text: 'Thunderstorms possible. Do not park under trees.' })
  if (n.low.temp <= 0)
    out.push({ kind: 'cold', text: 'It freezes. Drain outside water tanks and hoses, or keep the heating on.' })
  if (van.popTop && n.gust.gust >= 50)
    out.push({ kind: 'wind', text: `Gusts from the ${from}. Most makers want the pop-top closed above about 50 km/h.` })
  else if (n.gust.gust >= 55)
    out.push({ kind: 'wind', text: `Gusts from the ${from}. Awning in, nose of the van into the wind.` })
  if (n.snow >= 1) out.push({ kind: 'snow', text: `About ${Math.round(n.snow)} cm of fresh snow by morning. Keep a shovel inside, not outside.` })
  if (n.rain >= 10 && surface && SOFT.test(surface))
    out.push({ kind: 'rain', text: `${Math.round(n.rain)} mm of rain on ${surface}: you may get stuck. Park near the hard edge.` })
  if (n.low.temp >= 20) out.push({ kind: 'heat', text: 'A warm night, never below 20 °C. Look for shade and cross-ventilation.' })
  return out
}

/** Weather codes of the World Meteorological Organization in a few words. */
export function skyWord(code: number): string {
  if (code === 0) return 'Clear'
  if (code <= 2) return 'Some clouds'
  if (code === 3) return 'Overcast'
  if (code <= 48) return 'Fog'
  if (code <= 57) return 'Drizzle'
  if (code <= 67) return 'Rain'
  if (code <= 77) return 'Snow'
  if (code <= 82) return 'Showers'
  if (code <= 86) return 'Snow showers'
  return 'Thunderstorm'
}
