/**
 * The one map of the app. It is created once and stays; the screens only tell
 * it what to show. Nothing outside src/map talks to MapLibre directly.
 */
import type { Feature, FeatureCollection } from 'geojson'
import type * as maplibregl from 'maplibre-gl'
import helper from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { countryAt, country } from '../lib/countries'
import { distanceKm, type Bounds, type LatLon } from '../lib/geo'
import { live, saved } from '../state/store'
import { addPriceSign, addSigns } from './signs'
import { makeStyle, NOT_WITH_RULES, SIGNS_FROM, type Theme } from './style'

export type SourceName = 'density' | 'route' | 'needs' | 'bridges' | 'spots' | 'stops' | 'me' | 'chosen'
export type Hit = { layer: string; properties: Record<string, unknown>; at: LatLon }

let map: maplibregl.Map | null = null
let look: { theme: Theme; hills: boolean } = { theme: 'day', hills: false }
const data = new Map<SourceName, FeatureCollection>()
let mode: 'places' | 'trip' | 'rules' = 'places'
let viewBefore: { center: [number, number]; zoom: number } | null = null
let hidden = ''
let padding = { top: 0, bottom: 0, left: 0, right: 0 }
let wish: (() => void) | null = null
let still = false

/** Moves the map. If it has not arrived yet, the last wish is granted as soon as it has. */
function move(run: () => void) {
  if (map) run()
  else wish = run
}

let drawn: () => void
/** Resolves when the first map is complete on the screen. */
export const firstMap = new Promise<void>((done) => (drawn = done))

export type MapEvents = { hit: (h: Hit) => void; empty: (p: LatLon) => void; hold: (p: LatLon) => void }

/** "blind" is a browser without WebGL, "missing" a connection that broke off. The rest of the app works without the map. */
export async function startMap(container: HTMLElement, events: MapEvents): Promise<'ready' | 'blind' | 'missing'> {
  if (map) {
    // The page was rebuilt around the map (only happens while developing).
    container.replaceWith(map.getContainer())
    return 'ready'
  }
  void fetch(helper).catch(() => undefined) // the library asks for its helper late; by then the browser has it
  const engine = await import('./engine').catch(() => null)
  if (!engine) return 'missing'
  engine.setWorkerUrl(helper)
  const { view } = saved.get()
  try {
    map = new engine.Map({
      container, style: makeStyle(look.theme, look.hills), center: [view.lon, view.lat], zoom: view.zoom, minZoom: 2.5, maxZoom: 18,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, renderWorldCopies: false, fadeDuration: 150,
    })
  } catch {
    return 'blind'
  }
  map.jumpTo({ padding }) // the sheet was there before the map
  still = true // no flight across the country on the first picture
  wish?.()
  still = false
  map.setMissingStyleImageResolver((name) => addPriceSign(map!, name))
  map.touchZoomRotate.disableRotation()
  map.keyboard.disableRotation()
  map.addControl(new engine.AttributionControl({ compact: true }), 'bottom-right')
  map.on('style.load', () => {
    addSigns(map!)
    for (const [name, value] of data) source(name)?.setData(value)
    paintMode()
    hideSpot(hidden)
  })
  map.on('moveend', report)
  map.on('idle', reportTown)
  map.on('click', (e) => {
    const p = { lat: e.lngLat.lat, lon: e.lngLat.lng }
    const { picking } = live.get()
    if (picking) return picking(p)
    const hit = at(e.point)
    if (hit) events.hit(hit)
    else events.empty(p)
  })
  map.on('contextmenu', (e) => events.hold({ lat: e.lngLat.lat, lon: e.lngLat.lng }))
  holdToPick(map, events.hold)
  map.on('mousemove', (e) => {
    map!.getCanvas().style.cursor = live.get().picking ? 'crosshair' : at(e.point) ? 'pointer' : ''
  })
  // The library writes failed tiles to the console by default; offline that is normal.
  map.on('error', () => undefined)
  map.once('idle', drawn)
  report() // so that the places load next to the map and not after it
  if (import.meta.env.DEV || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) Object.assign(window, { map })
  return 'ready'
}

/** iPhones send no "contextmenu" for a long press, so it is measured here. */
function holdToPick(m: maplibregl.Map, hold: (p: LatLon) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => clearTimeout(timer)
  m.on('touchstart', (e) => {
    stop()
    if (e.points.length !== 1) return
    const p = { lat: e.lngLat.lat, lon: e.lngLat.lng }
    timer = setTimeout(() => hold(p), 550)
  })
  for (const name of ['touchmove', 'touchend', 'touchcancel', 'move'] as const) m.on(name, stop)
}

const TAPPABLE = ['chosen', 'stops', 'spots', 'bridges', 'needs', 'density', 'rule-signs', 'rules']

function at(point: maplibregl.Point): Hit | null {
  const layers = TAPPABLE.filter((l) => map!.getLayer(l) && (!l.startsWith('rule') || mode === 'rules'))
  const around = 9 // a finger is not a needle
  const found = map!.queryRenderedFeatures([[point.x - around, point.y - around], [point.x + around, point.y + around]], { layers })
  if (!found.length) return null
  const best = found.reduce((a, b) => (TAPPABLE.indexOf(b.layer.id) < TAPPABLE.indexOf(a.layer.id) ? b : a))
  const where = map!.unproject(point)
  const g = best.geometry
  const spot = g.type === 'Point' ? { lon: g.coordinates[0], lat: g.coordinates[1] } : { lon: where.lng, lat: where.lat }
  return { layer: best.layer.id, properties: best.properties, at: spot }
}

function source(name: SourceName) {
  return map?.getSource(name) as maplibregl.GeoJSONSource | undefined
}

export function show(name: SourceName, features: Feature[]) {
  const value: FeatureCollection = { type: 'FeatureCollection', features }
  data.set(name, value)
  source(name)?.setData(value)
}

export const point = (p: LatLon, properties: Record<string, unknown>): Feature => ({
  type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
})

/** Leaves out the small sign of one place, because it has a large one right now. */
export function hideSpot(id: string) {
  hidden = id
  if (map?.getLayer('spots')) map.setFilter('spots', ['!=', ['get', 'id'], id])
}

/**
 * The rules have a map of their own: Europe in four colours, each country with
 * its sign. A trip is about the road, so the places wait until you zoom in.
 */
export function mapMode(next: typeof mode) {
  if (next === mode) return
  const before = mode
  mode = next
  paintMode()
  const { view } = saved.get()
  if (mode === 'rules') viewBefore = map ? { center: map.getCenter().toArray(), zoom: map.getZoom() } : { center: [view.lon, view.lat], zoom: view.zoom }
  else if (before === 'rules' && viewBefore) {
    const back = viewBefore
    move(() => map!.jumpTo({ ...back, padding }))
    viewBefore = null
  }
}

function paintMode() {
  if (!map?.getLayer('rules')) return
  for (const { id } of map.getStyle().layers) {
    const visible = id.startsWith('rule') ? mode === 'rules' : mode === 'rules' ? !NOT_WITH_RULES.test(id) : !(mode === 'trip' && id === 'density')
    map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
  }
  map.setLayerZoomRange('spots', mode === 'trip' ? 8.7 : SIGNS_FROM, 24)
}

export function setLook(theme: Theme, hills: boolean) {
  if (look.theme === theme && look.hills === hills) return
  look = { theme, hills }
  map?.setStyle(makeStyle(theme, hills), { diff: false })
}

/** Parts of the map that are covered by the sheet or the search sign. */
export function setPadding(p: { top: number; bottom: number }) {
  if (p.top === padding.top && p.bottom === padding.bottom) return
  padding = { ...padding, ...p }
  map?.easeTo({ padding, duration: 250 })
}

const calm = () => still || matchMedia('(prefers-reduced-motion: reduce)').matches

export const flyTo = (p: LatLon, zoom?: number) =>
  move(() => {
    const target = { center: [p.lon, p.lat] as [number, number], zoom: zoom ?? Math.max(map!.getZoom(), 12), padding }
    if (calm()) map!.jumpTo(target)
    else map!.flyTo({ ...target, speed: 1.8, maxDuration: 1600 })
  })

/** Moves only as far as needed so that a point can be seen. */
export const reveal = (p: LatLon) =>
  move(() => {
    const { x, y } = map!.project([p.lon, p.lat])
    const box = map!.getContainer().getBoundingClientRect()
    const inside = x > 40 && x < box.width - 40 && y > padding.top + 70 && y < box.height - padding.bottom - 20
    if (!inside || map!.getZoom() < 8) flyTo(p, Math.max(map!.getZoom(), 11))
  })

/** The margin comes on top of what the sheet and the search sign cover. */
export const fitBounds = (b: Bounds, maxZoom = 13, margin = 50) =>
  move(() => {
    // The sheet may be moving right now, and a new flight would cut that movement
    // off. So its end is set first, in a way that nothing jumps on the screen.
    const { clientWidth, clientHeight } = map!.getContainer()
    const middle: [number, number] = [clientWidth / 2, (padding.top + clientHeight - padding.bottom) / 2]
    map!.jumpTo({ center: map!.unproject(middle), padding })
    map!.fitBounds([[b.w, b.s], [b.e, b.n]], { padding: margin, maxZoom, duration: calm() ? 0 : 900 })
  })

export const zoomBy = (step: number) => map?.easeTo({ zoom: map.getZoom() + step, duration: calm() ? 0 : 250 })
export const resizeMap = () => map?.resize()

function report() {
  if (!map || mode === 'rules') return // the map of the rules is only a visit
  const c = map.getCenter()
  const box = map.getContainer().getBoundingClientRect()
  if (!box.width) return
  const a = map.unproject([0, padding.top])
  const b = map.unproject([box.width, Math.max(padding.top + 60, box.height - padding.bottom)])
  const center = { lat: c.lat, lon: c.lng }
  const zoom = map.getZoom()
  live.set({ center, zoom, bounds: { w: a.lng, n: a.lat, e: b.lng, s: b.lat } })
  saved.set({ view: { ...center, zoom } })
}

/** The town sign: the most fitting place name near the middle of the map. */
function reportTown() {
  if (!map || mode === 'rules') return
  const c = map.getCenter()
  const center = { lat: c.lat, lon: c.lng }
  const zoom = map.getZoom()
  let town = ''
  if (zoom >= 7) {
    const weight: Record<string, number> = zoom >= 11 ? { city: 0.4, town: 0.6, village: 1 } : { city: 0.45, town: 1 }
    let best = zoom >= 11 ? 14 : 70
    for (const f of map.querySourceFeatures('osm', { sourceLayer: 'place' })) {
      const w = weight[f.properties.class as string]
      if (!w || f.geometry.type !== 'Point') continue
      const d = distanceKm(center, { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }) * w
      if (d < best) {
        best = d
        town = String(f.properties['name:latin'] ?? f.properties.name ?? '')
      }
    }
  }
  if (!town) town = country(countryAt(center))?.name ?? (zoom < 5.5 ? 'Europe' : '')
  if (town && town !== live.get().town) live.set({ town })
}
