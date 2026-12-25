/**
 * Driving routes for the size of your van, from the Valhalla server that the
 * German OpenStreetMap association runs for everyone. It is free and shared,
 * so: one request at a time, at most one per second, and nothing is asked
 * twice.
 */
import { services } from '../config'
import { decodePolyline, simplify, type LatLon, type Line } from './geo'
import type { Van } from './van'

export type Leg = {
  /** What was asked, so that a changed stop or van asks again. */
  key: string
  km: number
  hours: number
  line: Line
  toll: boolean
  ferry: boolean
}
export type RouteOptions = { avoidTolls: boolean; avoidMotorways: boolean }

export const legKey = (a: LatLon, b: LatLon, van: Van, o: RouteOptions) =>
  [a.lat.toFixed(5), a.lon.toFixed(5), b.lat.toFixed(5), b.lon.toFixed(5), van.height, van.width, o.avoidTolls ? 't' : '', o.avoidMotorways ? 'm' : ''].join('/')

let queue: Promise<unknown> = Promise.resolve()
let lastCall = 0

/** Runs jobs one after the other with a second between them. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    const wait = lastCall + 1100 - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastCall = Date.now()
    return job()
  })
  queue = next.catch(() => undefined)
  return next
}

/** The service works, but there is no road between these stops. */
export class NoRoad extends Error {}

type Answer = {
  trip?: { legs: { shape: string; summary: { length: number; time: number; has_toll: boolean; has_ferry: boolean } }[] }
  error?: string
  error_code?: number
}

/** Routes through all points in one request. Points are limited to 20 by the server. */
export function route(points: LatLon[], van: Van, o: RouteOptions, signal?: AbortSignal): Promise<Leg[]> {
  return inTurn(async () => {
    const ask = {
      locations: points.map((p) => ({ lat: Number(p.lat.toFixed(5)), lon: Number(p.lon.toFixed(5)) })),
      costing: 'auto',
      costing_options: {
        auto: {
          height: van.height / 100,
          width: van.width / 100,
          use_tolls: o.avoidTolls ? 0 : 0.5,
          use_highways: o.avoidMotorways ? 0 : 1,
        },
      },
      directions_type: 'none',
      units: 'kilometers',
    }
    const url = `${services().routing}/route?json=${encodeURIComponent(JSON.stringify(ask))}`
    const answer = await fetch(url, { signal })
    const body = (await answer.json().catch(() => ({}))) as Answer
    if (!body.trip) throw explain(body, answer.status)
    return body.trip.legs.map((l, i) => ({
      key: legKey(points[i], points[i + 1], van, o),
      km: l.summary.length,
      hours: l.summary.time / 3600,
      line: simplify(decodePolyline(l.shape), 8),
      toll: l.summary.has_toll,
      ferry: l.summary.has_ferry,
    }))
  })
}

function explain(body: Answer, status: number): Error {
  if (body.error_code === 442) return new NoRoad('No road that fits your van connects these two places.')
  if (body.error_code === 171 || body.error_code === 170) return new NoRoad('One of these two places is too far from a road.')
  if (body.error_code === 154) return new NoRoad('This is too far for the free route service. Add a stop in between.')
  if (status === 429) return new Error('The free route service is busy. Try again in a minute.')
  return new Error('The route service did not answer. Try again in a minute.')
}

export type Asked = { legs: Leg[]; blocked: Record<string, string> }

/**
 * Asks for all legs at once. If that fails because of one leg, the list is cut
 * in half again and again until that leg is found; the others still work.
 */
export async function routeAll(points: LatLon[], van: Van, o: RouteOptions, signal?: AbortSignal, ask = route): Promise<Asked> {
  try {
    return { legs: await ask(points, van, o, signal), blocked: {} }
  } catch (e) {
    if (!(e instanceof NoRoad)) throw e
    if (points.length === 2) return { legs: [], blocked: { [legKey(points[0], points[1], van, o)]: e.message } }
    const middle = Math.floor(points.length / 2)
    const a = await routeAll(points.slice(0, middle + 1), van, o, signal, ask)
    const b = await routeAll(points.slice(middle), van, o, signal, ask)
    return { legs: [...a.legs, ...b.legs], blocked: { ...a.blocked, ...b.blocked } }
  }
}
