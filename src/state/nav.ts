/** Every screen has its own address behind the #, so that links and the back button work. */
import { useSyncExternalStore } from 'react'
import type { LatLon } from '../lib/geo'

export type Screen =
  | { at: 'map' }
  | { at: 'place'; id: string; lat: number; lon: number }
  | { at: 'point'; lat: number; lon: number; name: string }
  | { at: 'trip' }
  | { at: 'shared'; data: string }
  | { at: 'van'; part: string }
  | { at: 'rules'; cc: string }
  | { at: 'journal'; id: string }
  | { at: 'more'; part: string }

const where = (text = ''): LatLon | null => {
  const [lat, lon] = text.split(',').map(Number)
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null
}

export function parse(hash: string): Screen {
  const [name = '', a = '', b = ''] = hash.replace(/^#\/?/, '').split('/')
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return ''
    }
  }
  switch (name) {
    case 'place': {
      const p = where(b)
      return p && /^[nwr]\d+$/.test(a) ? { at: 'place', id: a, ...p } : { at: 'map' }
    }
    case 'point': {
      const p = where(a)
      return p ? { at: 'point', ...p, name: decode(b).slice(0, 90) } : { at: 'map' }
    }
    case 't':
      return { at: 'shared', data: a }
    case 'trip':
      return { at: 'trip' }
    case 'van':
      return { at: 'van', part: a }
    case 'rules':
      return { at: 'rules', cc: a.toUpperCase() }
    case 'journal':
      return { at: 'journal', id: a }
    case 'more':
      return { at: 'more', part: a }
    default:
      return { at: 'map' }
  }
}

const at = (p: LatLon) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`
export const link = {
  map: '#/',
  place: (id: string, p: LatLon) => `#/place/${id}/${at(p)}`,
  point: (p: LatLon, name = '') => `#/point/${at(p)}${name ? '/' + encodeURIComponent(name) : ''}`,
  trip: '#/trip',
  van: (part = '') => `#/van${part ? '/' + part : ''}`,
  rules: (cc = '') => `#/rules${cc ? '/' + cc : ''}`,
  journal: (id = '') => `#/journal${id ? '/' + id : ''}`,
  more: (part = '') => `#/more${part ? '/' + part : ''}`,
}

let current = { hash: '', screen: { at: 'map' } as Screen }
function read(): Screen {
  if (location.hash !== current.hash) current = { hash: location.hash, screen: parse(location.hash) }
  return current.screen
}

const listen = (l: () => void) => {
  addEventListener('hashchange', l)
  return () => removeEventListener('hashchange', l)
}
export const useScreen = () => useSyncExternalStore(listen, read)
export const screenNow = read
export const go = (hash: string) => {
  location.hash = hash
}
/** Replaces the address without a new step for the back button. */
export const swap = (hash: string) => {
  history.replaceState(null, '', hash)
  dispatchEvent(new HashChangeEvent('hashchange'))
}
let steps = 0
if (typeof window !== 'undefined') addEventListener('hashchange', () => steps++)
/** One step back inside the app; a page opened from a link goes to the fallback. */
export function back(fallback = '#/') {
  if (steps > 0) history.back()
  else go(fallback)
}
