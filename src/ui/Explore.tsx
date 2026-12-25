/** The first screen: where can I sleep tonight? */
import { SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { distanceKm } from '../lib/geo'
import { count, km, plural } from '../lib/format'
import { readableHours } from '../lib/hours'
import { fact, SERVICE_WORDS, SLEEP_WORDS, type ServiceKind, type SleepFact, type SleepKind, type Spot } from '../lib/spots'
import { fit, metres, PRESETS, vanFrom, type Van } from '../lib/van'
import { plateText, START_FILTERS, type Filters } from '../lib/filter'
import { showAround } from '../map/feeds'
import { SIGNS_FROM } from '../map/style'
import { link } from '../state/nav'
import { saved, useLive, useSaved } from '../state/store'
import { Chip, Switch, useWide, Waiting } from './bits'
import { locate, TownSearch } from './Search'
import { NeedSign, SpotSign } from './signs'
import { VanDrawing } from './VanDrawing'

const NEEDS: [Filters['needs'][number], string][] = [
  ['water', 'Water'], ['dump', 'Dump station'], ['power', 'Electricity'], ['toilets', 'Toilets'], ['shower', 'Shower'],
]
const KINDS: [SleepKind, string][] = [
  ['stopover', 'Stopovers'], ['campsite', 'Campsites'], ['parking', 'Car parks'], ['rest_area', 'Rest areas'], ['services', 'Motorway services'],
]
const SERVICES: ServiceKind[] = ['water', 'dump', 'toilets', 'shower', 'laundry', 'lpg', 'bottles', 'repair']

const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
const change = (f: Partial<Filters>) => saved.set((s) => ({ filters: { ...s.filters, ...f } }))

export function ChooseVan() {
  return (
    <section className="welcome">
      <h1>Where can I sleep tonight, and how long can I stay?</h1>
      <p>Pick the van that looks most like yours. The map then shows only places it fits, and warns about bridges it does not.</p>
      <div className="presets">
        {PRESETS.map((p) => (
          <button
            key={p.id} type="button"
            onClick={(e) => {
              e.currentTarget.closest('.sheet-body, .panel-body')?.scrollTo(0, 0)
              saved.set((s) => ({ van: vanFrom(p.id, { people: s.van.people }), vanChosen: true }))
            }}
          >
            <VanDrawing van={{ ...p, preset: p.id }} scale={0.2} />
            <strong>{p.label}</strong>
            <small>{p.example}</small>
          </button>
        ))}
      </div>
    </section>
  )
}

/** What a place offers, in words. */
function offers(s: Spot): string {
  const names: [SleepFact, string][] = [['water', 'water'], ['dump', 'dump station'], ['power', 'electricity'], ['toilets', 'toilets'], ['shower', 'shower']]
  const list = names.filter(([f]) => fact(s, f)).map(([, n]) => n)
  const text = list.join(', ')
  return text && text[0].toUpperCase() + text.slice(1)
}

export function SpotRow({ spot: s, van, away }: { spot: Spot; van: Van; away: string }) {
  const f = fit(van, s, new Date())
  const price = plateText(s)
  const kind = SLEEP_WORDS[s.kind]
  const cost = price === 'free' ? 'free' : price || (fact(s, 'fee') ? 'costs money' : '')
  return (
    <li>
      <a className="row" href={link.place(s.id, s)}>
        <SpotSign kind={s.kind} no={f.ok === false} />
        <span className="row-main">
          <strong>{s.name || kind}</strong>
          <span>{[s.name && kind, cost].filter(Boolean).join(', ') || 'No details recorded'}</span>
          {offers(s) && <span className="soft">{offers(s)}</span>}
          {f.ok === false && <span className="bad">{f.why[0]}</span>}
          {f.open === 'closed' && <span className="bad">Closed now{s.hours && s.hours.length < 40 ? ` (${readableHours(s.hours)})` : ''}</span>}
        </span>
        <span className="row-side">{away}</span>
      </a>
    </li>
  )
}

function FilterPanel({ f }: { f: Filters }) {
  return (
    <div className="filters">
      <h2>The place itself must have</h2>
      <div className="chips">
        {NEEDS.map(([n, label]) => <Chip key={n} on={f.needs.includes(n)} onClick={() => change({ needs: flip(f.needs, n) })}>{label}</Chip>)}
      </div>
      <h2>Kinds of places</h2>
      <div className="chips">
        {KINDS.map(([k, label]) => (
          <Chip key={k} on={f.kinds.includes(k)} onClick={() => change({ kinds: flip(f.kinds, k) })}>
            <SpotSign kind={k} size={20} /> {label}
          </Chip>
        ))}
      </div>
      <h2>Also show on the map</h2>
      <div className="chips">
        {SERVICES.map((k) => (
          <Chip key={k} on={f.services.includes(k)} onClick={() => change({ services: flip(f.services, k) })}>
            <NeedSign kind={k} size={20} /> {SERVICE_WORDS[k]}
          </Chip>
        ))}
      </div>
      <Switch label="Bridges and bars too low for my van" on={f.bridges} onChange={(bridges) => change({ bridges })} />
      <button type="button" className="text-button" onClick={() => change(START_FILTERS)}>Reset all filters</button>
    </div>
  )
}

export function Explore() {
  const wide = useWide()
  const spots = useLive((l) => l.spots)
  const bounds = useLive((l) => l.bounds)
  const zoom = useLive((l) => l.zoom)
  const center = useLive((l) => l.center)
  const me = useLive((l) => l.me)
  const van = useSaved((s) => s.van)
  const chosen = useSaved((s) => s.vanChosen)
  const f = useSaved((s) => s.filters)
  const [more, setMore] = useState(false)
  const [length, setLength] = useState(30)
  useEffect(() => setLength(30), [bounds, f])

  const extra = f.needs.length + f.services.length + (f.kinds.length === START_FILTERS.kinds.length && f.kinds.every((k) => START_FILTERS.kinds.includes(k)) ? 0 : 1)
  const inView = me && bounds && me.lon > bounds.w && me.lon < bounds.e && me.lat > bounds.s && me.lat < bounds.n
  const from = inView ? me : center
  const far = zoom < SIGNS_FROM
  return (
    <div className="explore">
      {wide && <TownSearch />}
      {chosen ? <h1 className="hidden">Places to sleep</h1> : <ChooseVan />}
      <div className="explore-head">
        {far ? (
          <p className="count">Every dot is a group of places. Zoom in to see them.</p>
        ) : spots ? (
          <p className="count">
            <strong>{plural(spots.length, 'place')}</strong> on this map{f.fits && chosen ? ` for a van ${metres(van.height)} high` : ''}
          </p>
        ) : (
          <Waiting>Loading places</Waiting>
        )}
      </div>
      <div className="chips scroll">
        <Chip on={f.fits} onClick={() => change({ fits: !f.fits })}>Fits my van</Chip>
        <Chip on={f.free} onClick={() => change({ free: !f.free })}>Free</Chip>
        <Chip on={f.open} onClick={() => change({ open: !f.open })}>Open now</Chip>
        <button type="button" className="chip" aria-expanded={more} onClick={() => setMore(!more)}>
          <SlidersHorizontal size={17} aria-hidden="true" /> More{extra ? ` (${extra})` : ''}
        </button>
      </div>
      {more && <FilterPanel f={f} />}
      {far && (
        <div className="empty">
          <p>Search for a town with the yellow sign, or start where you are.</p>
          <button type="button" className="button" onClick={() => locate()}>Show places near me</button>
        </div>
      )}
      {spots && spots.length === 0 && !far && (
        <div className="empty">
          <p>Nothing on this part of the map{f.free || f.open || f.needs.length > 0 ? ' with these filters' : ''}.</p>
          <div className="actions">
            {center && <button type="button" className="button" onClick={() => void showAround(center)}>Show the nearest places</button>}
            {(f.free || f.open || f.needs.length > 0) && (
              <button type="button" className="button quiet" onClick={() => change({ free: false, open: false, needs: [] })}>Drop the filters</button>
            )}
          </div>
        </div>
      )}
      {spots && from && spots.length > 0 && (
        <>
          <ul className="rows">
            {spots.slice(0, length).map((s) => <SpotRow key={s.id} spot={s} van={van} away={km(distanceKm(from, s))} />)}
          </ul>
          {spots.length > length && (
            <button type="button" className="button wide-button" onClick={() => setLength(length + 50)}>
              Show more of {count(spots.length)}
            </button>
          )}
        </>
      )}
    </div>
  )
}
