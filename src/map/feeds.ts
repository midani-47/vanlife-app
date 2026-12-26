/**
 * Keeps the map up to date. Whenever the view, the filters, the van or the
 * trip changes, the matching function here works out what to draw.
 */
import type { Feature } from 'geojson'
import { boundsAround, distanceKm, type Bounds, type LatLon } from '../lib/geo'
import { matches, plateText } from '../lib/filter'
import { legKey } from '../lib/route'
import { fact, limitsIn, loadOverview, servicesIn, spotsIn, spotsNear, type SleepKind, type Spot } from '../lib/spots'
import { fit, tooLow } from '../lib/van'
import { currentTrip, live, saved, toast } from '../state/store'
import { screenNow } from '../state/nav'
import { fitBounds, flyTo, hideSpot, mapMode, point, show } from './map'
import { DOTS_UNTIL, LIMITS_FROM, SIGNS_FROM } from './style'

const ORDER: Record<SleepKind, number> = { stopover: 0, campsite: 1, parking: 2, rest_area: 3, services: 4 }

const grow = (b: Bounds, by: number): Bounds => {
  const dx = (b.e - b.w) * by
  const dy = (b.n - b.s) * by
  return { w: b.w - dx, e: b.e + dx, s: b.s - dy, n: b.n + dy }
}
const inside = (p: LatLon, b: Bounds) => p.lon >= b.w && p.lon <= b.e && p.lat >= b.s && p.lat <= b.n

let turn = { spots: 0, needs: 0, bridges: 0 }
let warned = false

function dataProblem() {
  if (warned) return
  warned = true
  toast(live.get().online ? 'The place data did not load. Please reload the page.' : 'You are offline and this area was not saved.')
}

let dots = false
/** The file with the dots is large, so it is only loaded when somebody zooms out that far. */
async function feedDots() {
  const { bounds, zoom } = live.get()
  if (dots || !bounds || zoom > DOTS_UNTIL) return
  dots = true
  try {
    show('density', (await loadOverview()).map(([lat, lon, n]) => point({ lat: lat / 100, lon: lon / 100 }, { n })))
  } catch {
    dots = false
    dataProblem()
  }
}

async function feedSpots() {
  const mine = ++turn.spots
  const { bounds, zoom, me, center } = live.get()
  const { filters, van } = saved.get()
  if (!bounds || !center) return
  if (zoom < SIGNS_FROM) {
    show('spots', [])
    live.set({ spots: null })
    return
  }
  let list: Spot[]
  try {
    list = await spotsIn(grow(bounds, 0.15))
  } catch {
    return dataProblem()
  }
  if (mine !== turn.spots) return // the map has moved on meanwhile
  const now = new Date()
  const chosen = list.filter((s) => matches(s, filters, van, now))
  show(
    'spots',
    chosen.map((s) => {
      const f = fit(van, s, now)
      const rank = ORDER[s.kind] * 4 + (f.ok ? 0 : 3) + (s.name ? 0 : 2) + (fact(s, 'fee') === false ? -1 : 0) + (f.open === 'closed' ? 8 : 0)
      const no = f.ok === false
      return point(s, { id: s.id, name: s.name, icon: `spot-${s.kind}${no ? '-no' : ''}`, price: no ? '' : plateText(s), sort: rank })
    }),
  )
  const from = me && inside(me, bounds) ? me : center
  live.set({
    spots: chosen
      .filter((s) => inside(s, bounds))
      .map((s) => [distanceKm(from, s), s] as const)
      .sort((a, b) => a[0] - b[0])
      .map((x) => x[1]),
  })
}

async function feedNeeds() {
  const mine = ++turn.needs
  const { bounds, zoom, center } = live.get()
  const { services } = saved.get().filters
  if (!bounds || !center || !services.length || zoom < 8) return show('needs', [])
  const list = await servicesIn(grow(bounds, 0.1)).catch(() => null)
  if (mine !== turn.needs || !list) return
  const wanted = list.filter((s) => services.includes(s.kind))
  // A big city has thousands of toilets and fountains; the nearest are enough.
  const most = 4000
  const near = wanted.length <= most ? wanted : wanted.sort((a, b) => distanceKm(center, a) - distanceKm(center, b)).slice(0, most)
  show('needs', near.map((s) => point(s, { id: s.id, kind: s.kind, name: s.name, yes: s.yes, no: s.no, sort: services.indexOf(s.kind) })))
}

async function feedBridges() {
  const mine = ++turn.bridges
  const { bounds, zoom } = live.get()
  const { filters, van } = saved.get()
  if (!bounds || !filters.bridges || zoom < LIMITS_FROM) return show('bridges', [])
  const list = await limitsIn(grow(bounds, 0.1)).catch(() => null)
  if (mine !== turn.bridges || !list) return
  show(
    'bridges',
    list
      .filter((l) => tooLow(van, l.height))
      .map((l) => {
        const middle = { lat: (l.a.lat + l.b.lat) / 2, lon: (l.a.lon + l.b.lon) / 2 }
        return point(middle, { id: l.id, height: l.height, kind: l.kind, label: (l.height / 100).toFixed(1) })
      }),
  )
}

function feedTrip() {
  const s = saved.get()
  const trip = currentTrip(s)
  const at = screenNow().at
  if (!trip || !trip.stops.length || (at !== 'trip' && at !== 'place' && at !== 'point' && at !== 'map')) {
    show('route', [])
    show('stops', [])
    return
  }
  const lines: Feature[] = []
  for (let i = 1; i < trip.stops.length; i++) {
    const leg = s.legs[legKey(trip.stops[i - 1], trip.stops[i], s.van, trip)]
    if (leg) lines.push({ type: 'Feature', properties: { leg: i }, geometry: { type: 'LineString', coordinates: leg.line } })
  }
  show('route', lines)
  show('stops', trip.stops.map((x, i) => {
    const name = x.name.length > 26 ? x.name.slice(0, 25).trimEnd() + '\u2026' : x.name
    return point(x, { key: x.key, short: String(i + 1), label: `${i + 1}  ${name}` })
  }))
}

function feedMe() {
  const { me } = live.get()
  if (!me) return show('me', [])
  const ring: [number, number][] = []
  const lat = me.accuracy / 111_320
  const lon = lat / Math.max(0.05, Math.cos((me.lat * Math.PI) / 180))
  for (let a = 0; a <= 360; a += 10) ring.push([me.lon + lon * Math.cos((a * Math.PI) / 180), me.lat + lat * Math.sin((a * Math.PI) / 180)])
  show('me', [
    ...(me.accuracy > 25 && me.accuracy < 5000 ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } } as Feature] : []),
    point(me, {}),
  ])
}

/**
 * Goes to a point and zooms out until a few places to sleep are on the map,
 * because in the middle of a town there is often none.
 */
export async function showAround(p: LatLon, zoom = 11.5, count = 5) {
  const { filters, van } = saved.get()
  const now = new Date()
  let near: Spot[] = []
  for (const km of [6, 15, 40, 100]) {
    const list = await spotsNear(p, km).catch(() => [])
    near = list.filter((s) => matches(s, filters, van, now)).slice(0, count)
    if (near.length === count) break
  }
  if (!near.length) return flyTo(p, zoom)
  const reach = Math.max(...near.map((s) => distanceKm(p, s)))
  fitBounds(boundsAround(p, Math.max(1, reach)), zoom, 24)
}

/** The sign on a pole for the place that is open in the panel. Its small sign makes room for it. */
export function showChosen(p: LatLon | null, spot?: Spot | null) {
  const price = spot && plateText(spot)
  hideSpot(spot?.id ?? '')
  show('chosen', p ? [point(p, { icon: `up-${spot?.kind ?? 'point'}${price ? '|' + price : ''}` })] : [])
}

export function startFeeds(): () => void {
  let last = { ...live.get() }
  let before = saved.get()
  // The feeds may change the state themselves and so call these functions
  // again. That is why the new state is remembered before they start.
  const onLive = () => {
    const old = last
    const now = (last = { ...live.get() })
    if (now.bounds !== old.bounds) {
      void feedDots()
      void feedSpots()
      void feedNeeds()
      void feedBridges()
    }
    if (now.me !== old.me) feedMe()
  }
  const onSaved = () => {
    const old = before
    const now = (before = saved.get())
    if (now.filters !== old.filters || now.van !== old.van) {
      void feedSpots()
      void feedBridges()
    }
    if (now.filters !== old.filters) void feedNeeds()
    if (now.trips !== old.trips || now.trip !== old.trip || now.legs !== old.legs || now.van !== old.van) feedTrip()
  }
  const onScreen = () => {
    const { at } = screenNow()
    mapMode(at === 'rules' || at === 'trip' ? at : 'places')
    feedTrip()
  }
  const stop = [live.listen(onLive), saved.listen(onSaved)]
  addEventListener('hashchange', onScreen)
  onScreen()
  feedMe()
  void feedDots()
  void feedSpots()
  return () => {
    stop.forEach((s) => s())
    removeEventListener('hashchange', onScreen)
    turn = { spots: turn.spots + 1, needs: turn.needs + 1, bridges: turn.bridges + 1 }
  }
}
