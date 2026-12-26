/** The yellow sign tells you where you are; tap it to go somewhere else. */
import { LocateFixed, Search as SearchIcon, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { distanceKm, type LatLon } from '../lib/geo'
import { searchPlaces, village, type Place } from '../lib/search'
import { showAround } from '../map/feeds'
import { flyTo } from '../map/map'
import { screenNow } from '../state/nav'
import { addStop, live, toast, useLive, useSaved } from '../state/store'

export function PlaceSearch({ onPick, onClose, label = 'Search a town, street or coordinates', near }: {
  onPick: (p: Place) => void
  onClose: () => void
  label?: string
  near?: LatLon | null
}) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<Place[] | null>(null)
  const [error, setError] = useState('')
  const [mark, setMark] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const places = useSaved((s) => s.places)
  const center = useLive((l) => l.center)
  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    const q = text.trim()
    if (q.length < 2) {
      setFound(null)
      setError('')
      return
    }
    const stop = new AbortController()
    const timer = setTimeout(() => {
      searchPlaces(q, near ?? center, stop.signal).then(
        (list) => {
          setFound(list)
          setMark(0)
          setError(list.length ? '' : 'Nothing found. Try the name of the next town.')
        },
        (e: unknown) => {
          if ((e as Error).name === 'AbortError') return
          setFound(null)
          setError(navigator.onLine ? 'The search does not answer right now.' : 'The search needs a connection.')
        },
      )
    }, 280)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
    // The map may still be moving; only a new text starts a new search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const q = text.trim().toLowerCase()
  const own: Place[] = places
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .slice(0, q ? 3 : 5)
    .map((p) => ({ name: p.name, where: 'Saved place', lat: p.lat, lon: p.lon, zoom: 14 }))
  const list = [...own, ...(found ?? [])]
  const pick = (p: Place) => void village(p).then(onPick)
  return (
    <div className="search" role="search">
      <div className="town search-box">
        <SearchIcon size={20} aria-hidden="true" />
        <input
          ref={input} value={text} placeholder={label} aria-label={label} enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') setMark((m) => Math.min(list.length - 1, m + 1))
            if (e.key === 'ArrowUp') setMark((m) => Math.max(0, m - 1))
            if (e.key === 'Enter' && list[mark]) pick(list[mark])
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') e.preventDefault()
          }}
        />
        <button type="button" onClick={onClose} aria-label="Close the search"><X size={20} /></button>
      </div>
      {(list.length > 0 || error) && (
        <ul className="results">
          {list.map((p, i) => (
            <li key={`${p.lat},${p.lon},${i}`}>
              <button type="button" className={i === mark ? 'marked' : ''} onClick={() => pick(p)}>
                <strong>{p.name}</strong>
                <span>{p.where}</span>
                {center && <em>{Math.round(distanceKm(center, p)).toLocaleString('en-GB')} km</em>}
              </button>
            </li>
          ))}
          {error && <li className="results-note">{error}</li>}
        </ul>
      )}
    </div>
  )
}

export function TownSearch() {
  const [open, setOpen] = useState(false)
  const town = useLive((l) => l.town)
  if (open)
    return (
      <PlaceSearch
        onClose={() => setOpen(false)}
        onPick={(p) => {
          setOpen(false)
          // A town is asked for to sleep near it, a street or a region to see just that.
          if (p.zoom > 11 && p.zoom < 14) void showAround(p, p.zoom)
          else flyTo(p, p.zoom)
          // Who searches while planning a trip mostly wants to go there.
          if (screenNow().at === 'trip') toast(p.name, { label: 'Add to trip', run: () => addStop(p) })
        }}
      />
    )
  return (
    <button type="button" className="town town-button" onClick={() => setOpen(true)}>
      <span>{town || 'Vanlife'}</span>
      <SearchIcon size={22} aria-hidden="true" />
      <span className="hidden">Search another place</span>
    </button>
  )
}

export function locate(then?: (p: LatLon) => void) {
  if (!('geolocation' in navigator)) return toast('This browser cannot tell where you are.')
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      const me = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }
      live.set({ me })
      if (then) then(me)
      else void showAround(me)
    },
    (e) => toast(e.code === e.PERMISSION_DENIED ? 'Location is switched off for this site in your browser.' : 'Your position could not be found.'),
    { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
  )
}

export const LocateButton = () => (
  <button type="button" className="map-button" onClick={() => locate()} aria-label="Show where I am">
    <LocateFixed size={22} />
  </button>
)
