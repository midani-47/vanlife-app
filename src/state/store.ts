/**
 * The memory of the app.
 *
 * `saved` is everything worth keeping. It lives in the browser on this device
 * (IndexedDB) and nowhere else. `live` is what is on the screen right now and
 * is forgotten when the app closes.
 */
import { getMany as readMany, set as write } from 'idb-keyval'
import { useSyncExternalStore } from 'react'
import { START_FILTERS, type Filters } from '../lib/filter'
import type { Bounds, LatLon } from '../lib/geo'
import type { Leg } from '../lib/route'
import { today, newId } from '../lib/share'
import type { SleepKind, Spot } from '../lib/spots'
import type { Trip } from '../lib/trip'
import { FULL, vanFrom, type Levels, type Van } from '../lib/van'

export type SavedPlace = LatLon & { id: string; name: string; kind?: SleepKind; note: string; added: number }

export type Photo = { id: string; width: number; height: number }
export type Entry = {
  id: string
  /** yyyy-mm-dd */
  date: string
  title: string
  text: string
  place?: LatLon & { name: string; cc: string | null }
  slept: boolean
  photos: Photo[]
}

export type Area = { id: string; name: string; bounds: Bounds; maxZoom: number; tiles: number; bytes: number; saved: number }

export type Saved = {
  version: 1
  van: Van
  /** False until somebody has chosen a van; before that the app only guesses. */
  vanChosen: boolean
  levels: Levels
  sky: number
  trips: Trip[]
  trip: string | null
  legs: Record<string, Leg>
  places: SavedPlace[]
  journal: Entry[]
  checks: Record<string, string[]>
  filters: Filters
  theme: 'auto' | 'day' | 'night'
  hills: boolean
  view: LatLon & { zoom: number }
  areas: Area[]
}

/** Opens the map near home without asking for the location. */
function startView(): LatLon & { zoom: number } {
  const cities: Record<string, [number, number]> = {
    Vienna: [47.7, 13.6], Berlin: [52.4, 13.2], Zurich: [47.2, 8.4], Rome: [42.3, 12.4], Paris: [48.4, 2.4], Madrid: [40.4, -3.9],
    Lisbon: [39.1, -8.9], London: [51.6, -1.2], Dublin: [53.3, -7.2], Amsterdam: [52.2, 5.4], Brussels: [50.8, 4.6],
    Luxembourg: [49.7, 6.2], Copenhagen: [55.6, 10.8], Oslo: [60, 10.2], Stockholm: [59.3, 17.2], Helsinki: [60.6, 24.6],
    Prague: [49.9, 14.9], Warsaw: [52, 20.6], Budapest: [47.2, 19], Bratislava: [48.5, 18], Ljubljana: [46.1, 14.7],
    Zagreb: [45.4, 15.6], Belgrade: [44.6, 20.6], Athens: [38.3, 22.8], Sofia: [42.6, 24], Bucharest: [45.4, 25.4],
    Vilnius: [55, 24.4], Riga: [56.9, 24.6], Tallinn: [59, 25.2], Istanbul: [40.6, 29.6], Reykjavik: [64.1, -21],
  }
  const city = Intl.DateTimeFormat().resolvedOptions().timeZone?.split('/').pop() ?? ''
  const at = cities[city]
  return at ? { lat: at[0], lon: at[1], zoom: 8 } : { lat: 47.4, lon: 11.5, zoom: 6 }
}

const roomy = () => typeof innerWidth === 'number' && innerWidth >= 900

function fresh(): Saved {
  return {
    version: 1, van: vanFrom('l3h2'), vanChosen: false, levels: FULL, sky: 1, trips: [], trip: null, legs: {}, places: [],
    journal: [], checks: {}, filters: START_FILTERS, theme: 'auto', hills: roomy(), view: startView(), areas: [],
  }
}

export type Live = {
  /** What the map shows, after the last move. */
  bounds: Bounds | null
  center: LatLon | null
  zoom: number
  /** The town the map is centred on, read from the map itself. */
  town: string
  me: (LatLon & { accuracy: number }) | null
  online: boolean
  spots: Spot[] | null
  toast: { text: string; action?: { label: string; run: () => void } } | null
  /** Set while the next tap on the map chooses a place. */
  picking: ((p: LatLon) => void) | null
  sheet: 'low' | 'mid' | 'top'
}

function createStore<T extends object>(initial: T, onChange?: (state: T) => void) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(change: Partial<T> | ((s: T) => Partial<T>)) {
      state = { ...state, ...(typeof change === 'function' ? change(state) : change) }
      onChange?.(state)
      for (const l of [...listeners]) l()
    },
    listen(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
}

const KEY = 'vanlife'
/** The driving lines are large and change rarely, so they are stored on their own. */
const LEGS = 'vanlife-legs'
/** An emergency copy, written while the app closes, when the database would be too slow. */
const LAST = 'vanlife-last'
/** The app can be open twice, as a tab and from the home screen. Both see the same data. */
const otherWindows = new BroadcastChannel('vanlife')

let loaded = false
let changed = false
let writing = false
let writtenLegs: Saved['legs'] | undefined

async function writeNow() {
  changed = false
  const { legs, ...rest } = saved.get()
  await write(KEY, rest)
  if (legs !== writtenLegs) {
    await write(LEGS, legs)
    writtenLegs = legs
  }
  localStorage.removeItem(LAST)
  otherWindows.postMessage('changed')
}

/** The database is slow to answer a closing app, but this small store is instant. */
function writeBeforeClosing() {
  if (document.visibilityState !== 'hidden' || !loaded || !(changed || writing)) return
  const { legs: _, ...rest } = saved.get()
  try {
    localStorage.setItem(LAST, JSON.stringify(rest))
  } catch {
    // Full or forbidden; the database usually still makes it.
  }
}

async function readStored(): Promise<Saved> {
  const [rest, legs] = await readMany([KEY, LEGS])
  return repair({ ...rest, ...(legs ? { legs } : {}) })
}

/**
 * Writes every change at once, because phones close apps without warning.
 * Changes that arrive during a write are written together after it.
 */
async function keep() {
  if (!loaded) return
  changed = true
  if (writing) return
  writing = true
  while (changed) await writeNow().catch(() => toast('This browser does not let the app save anything (private mode?).'))
  writing = false
}

export const saved = createStore<Saved>(fresh(), () => void keep())
export const live = createStore<Live>({
  bounds: null, center: null, zoom: 0, town: '', me: null, online: navigator.onLine, spots: null, toast: null, picking: null, sheet: 'mid',
})

export function useSaved<T>(select: (s: Saved) => T): T {
  return useSyncExternalStore(saved.listen, () => select(saved.get()))
}
export function useLive<T>(select: (s: Live) => T): T {
  return useSyncExternalStore(live.listen, () => select(live.get()))
}

/** Older, incomplete or damaged data gets the missing fields from a fresh start. */
export function repair(data: unknown): Saved {
  const base = fresh()
  if (!data || typeof data !== 'object') return base
  // A field counts only if it is the same kind of thing as in a fresh start.
  const kind = (x: unknown) => (Array.isArray(x) ? 'list' : x === null ? 'nothing' : typeof x)
  const d = Object.fromEntries(Object.entries(data).filter(([k, v]) => k === 'trip' || kind(v) === kind(base[k as keyof Saved]))) as Partial<Saved>
  return {
    ...base, ...d, version: 1,
    van: { ...base.van, ...d.van },
    levels: { ...base.levels, ...d.levels },
    filters: { ...base.filters, ...d.filters },
    view: { ...base.view, ...d.view },
  }
}

export async function loadSaved(): Promise<void> {
  for (let attempt = 1; !loaded; attempt++) {
    try {
      const stored = await readStored()
      saved.set(stored)
      writtenLegs = stored.legs
      loaded = true
      const last = localStorage.getItem(LAST)
      if (last) saved.set(repair({ ...JSON.parse(last), legs: stored.legs })) // this also writes it to the database
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 200))
      else {
        // Nothing is written from here on, so that data that could not be read is not replaced by an empty start.
        setTimeout(() => toast('Your saved data could not be opened, so nothing is saved now. Please close the app and open it again.'), 1000)
        break
      }
    }
  }
  addEventListener('online', () => live.set({ online: true }))
  addEventListener('offline', () => live.set({ online: false }))
  addEventListener('visibilitychange', writeBeforeClosing)
  otherWindows.onmessage = async () => {
    if (!loaded || changed || writing) return // our own change is newer
    const stored = await readStored().catch(() => null)
    if (!stored || changed || writing) return
    writtenLegs = stored.legs
    loaded = false // taking over what the other window wrote is not a change
    saved.set(stored)
    loaded = true
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string, action?: { label: string; run: () => void }) {
  clearTimeout(toastTimer)
  live.set({ toast: { text, action } })
  toastTimer = setTimeout(() => live.set({ toast: null }), action ? 8000 : 4500)
}

// ---- Trips -----------------------------------------------------------------

export function newTrip(name = 'My trip'): Trip {
  return { id: newId(), name, start: today(1), depart: '10:00', stops: [], avoidTolls: false, avoidMotorways: false, maxHours: 4 }
}

export const currentTrip = (s: Saved) => s.trips.find((t) => t.id === s.trip) ?? null

export function changeTrip(change: (t: Trip) => Trip) {
  saved.set((s) => {
    const now = currentTrip(s)
    if (now) return { trips: s.trips.map((t) => (t.id === now.id ? change(t) : t)) }
    const made = change(newTrip())
    return { trips: [...s.trips, made], trip: made.id }
  })
}

/** Puts a town, an address or one of your saved places at the end of the trip. */
export function addStop(p: LatLon & { name: string }) {
  const known = saved.get().places.find((x) => x.lat === p.lat && x.lon === p.lon)
  const spot = known && /^[nwr]\d+$/.test(known.id) ? { spot: known.id, kind: known.kind } : {}
  // The first stop is where you set off, so nobody sleeps there unless you say so.
  changeTrip((t) => ({ ...t, stops: [...t.stops, { key: newId(), name: p.name, lat: p.lat, lon: p.lon, nights: t.stops.length ? 1 : 0, ...spot }] }))
}

/** Keeps the driving lines of the last hundred legs, so that a trip opens offline. */
export function rememberLegs(list: Leg[]) {
  saved.set((s) => {
    const all = { ...s.legs }
    for (const l of list) {
      delete all[l.key]
      all[l.key] = l
    }
    return { legs: Object.fromEntries(Object.entries(all).slice(-100)) }
  })
}
