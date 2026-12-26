/** The trip: stops as town signs along a road, with the drive in between. */
import { ArrowDown, ArrowUp, Download, ExternalLink, Fuel, Moon, Plus, Share2, Trash2, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { countriesAlong, country, ROAD_WORDS, STATUS_WORDS } from '../lib/countries'
import { count, clock, day, duration, km, plural } from '../lib/format'
import { lineBounds } from '../lib/geo'
import { legKey, routeAll, type Leg } from '../lib/route'
import { googleTrip, newId, pack, saveFile, toGpx, tripFromShare, tripToShare, unpack } from '../lib/share'
import { fact, SLEEP_WORDS } from '../lib/spots'
import { breakLeg, inspectLeg, tankStops, timeline, totals, type LegInfo, type Stop, type Tank, type Trip } from '../lib/trip'
import { metres } from '../lib/van'
import { plateText } from '../lib/filter'
import { fitBounds, flyTo } from '../map/map'
import { go, link } from '../state/nav'
import { addStop, changeTrip, currentTrip, live, newTrip, rememberLegs, saved, toast, useSaved } from '../state/store'
import { NumberField, Problem, Section, Switch, TitleField, Waiting } from './bits'
import { shareLink } from './Place'
import { PlaceSearch } from './Search'
import { HeightSign, NeedSign, SpotSign, StatusSign, TownSign } from './signs'

/** Asks for the driving lines that are missing, in as few requests as possible. */
function useRoutes(trip: Trip | null) {
  const van = useSaved((s) => s.van)
  const known = useSaved((s) => s.legs)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState<Record<string, string>>({})
  const [round, setRound] = useState(0)
  const keys = trip ? trip.stops.slice(1).map((s, i) => legKey(trip.stops[i], s, van, trip)) : []
  const missing = keys.map((k, i) => (known[k] || blocked[k] ? -1 : i)).filter((i) => i >= 0)
  const todo = missing.map((i) => keys[i]).join('|')

  useEffect(() => {
    if (!trip || !todo) return
    const stop = new AbortController()
    setError('')
    // A short pause, so that quick changes do not each ask the free server.
    const timer = setTimeout(async () => {
      const first = missing[0]
      let last = first
      while (missing.includes(last + 1) && last - first < 17) last++
      try {
        // What is stored here starts this effect again for the legs that are still missing.
        const found = await routeAll(trip.stops.slice(first, last + 2), van, trip, stop.signal)
        setBlocked((old) => ({ ...old, ...found.blocked }))
        rememberLegs(found.legs)
      } catch (e) {
        if (stop.signal.aborted) return
        setError(navigator.onLine ? (e instanceof TypeError ? 'The route service did not answer. Try again in a minute.' : (e as Error).message) : 'New routes need a connection.')
      }
    }, 700)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todo, round])

  return {
    legs: keys.map((k) => known[k] as Leg | undefined),
    blocked: keys.map((k) => (known[k] ? undefined : (blocked[k] as string | undefined))),
    waiting: missing.length > 0 && !error, error, again: () => setRound((r) => r + 1),
  }
}

/** Bridges, tanks and places to sleep along each leg; computed on this device. */
function useLegInfos(legs: (Leg | undefined)[]): (LegInfo | undefined)[] {
  const van = useSaved((s) => s.van)
  const [infos, setInfos] = useState<Record<string, LegInfo>>({})
  const keys = legs.map((l) => (l ? l.key : ''))
  useEffect(() => {
    let current = true
    void (async () => {
      for (const leg of legs) {
        if (!leg || infos[leg.key]) continue
        const info = await inspectLeg(leg, van, new Date()).catch(() => null)
        if (!current) return
        if (info) setInfos((old) => ({ ...old, [leg.key]: info }))
      }
    })()
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join('|')])
  return keys.map((k) => infos[k])
}

const setStop = (key: string, change: Partial<Stop>) => changeTrip((t) => ({ ...t, stops: t.stops.map((s) => (s.key === key ? { ...s, ...change } : s)) }))
const removeStop = (stop: Stop, index: number) => {
  changeTrip((t) => ({ ...t, stops: t.stops.filter((s) => s.key !== stop.key) }))
  toast(`${stop.name} removed`, {
    label: 'Undo',
    run: () => changeTrip((t) => ({ ...t, stops: [...t.stops.slice(0, index), stop, ...t.stops.slice(index)] })),
  })
}
const moveStop = (index: number, by: number) =>
  changeTrip((t) => {
    const stops = [...t.stops]
    const [x] = stops.splice(index, 1)
    stops.splice(index + by, 0, x)
    return { ...t, stops }
  })
const insertStop = (stop: Omit<Stop, 'key'>, index: number) =>
  changeTrip((t) => ({ ...t, stops: [...t.stops.slice(0, index), { ...stop, key: newId() }, ...t.stops.slice(index)] }))

function StopCard({ stop, index, last, when }: { stop: Stop; index: number; last: number; when: ReturnType<typeof timeline>[number] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="stop">
      <button type="button" className="stop-name" aria-expanded={open} onClick={() => { setOpen(!open); flyTo(stop, 12) }}>
        <TownSign>{stop.name}</TownSign>
      </button>
      <p className="stop-when">
        {when.arrive !== null && <>Arrive {day(when.arrive, when.zone)}, {clock(when.arrive, when.zone)}{when.shift !== 0 && ` local time (${plural(Math.abs(when.shift), 'hour')} ${when.shift > 0 ? 'ahead' : 'back'})`}. </>}
        {index === 0 && when.leave !== null && <>Leave {day(when.leave, when.zone)}, {clock(when.leave, when.zone)}. </>}
        {stop.nights > 0 ? plural(stop.nights, 'night') : index === 0 ? '' : 'Just passing through'}
      </p>
      {when.afterDark && (
        <p className="warn-line">
          <Moon size={17} aria-hidden="true" />{' '}
          {when.sunset ? `You arrive after dark, sunset is at ${clock(when.sunset, when.zone)}. Leave earlier, or pick a place that is easy to find.` : 'You arrive in the dark, because the sun does not rise there on that day. Pick a place that is easy to find.'}
        </p>
      )}
      {open && (
        <div className="stop-tools">
          <div className="stepper" role="group" aria-label="Nights">
            <button type="button" onClick={() => setStop(stop.key, { nights: Math.max(0, stop.nights - 1) })} aria-label="One night less">{'\u2212'}</button>
            <span>{plural(stop.nights, 'night')}</span>
            <button type="button" onClick={() => setStop(stop.key, { nights: Math.min(60, stop.nights + 1) })} aria-label="One night more">+</button>
          </div>
          <button type="button" className="icon-button" disabled={index === 0} onClick={() => moveStop(index, -1)} aria-label="Move up"><ArrowUp size={20} /></button>
          <button type="button" className="icon-button" disabled={index === last} onClick={() => moveStop(index, 1)} aria-label="Move down"><ArrowDown size={20} /></button>
          <button type="button" className="icon-button" onClick={() => removeStop(stop, index)} aria-label="Remove this stop"><Trash2 size={19} /></button>
          <a className="text-button" href={stop.spot ? link.place(stop.spot, stop) : link.point(stop, stop.name)}>Details and forecast</a>
        </div>
      )}
    </div>
  )
}

const TANK_WORDS: Record<Tank, string> = { fresh: 'fresh water', grey: 'waste water', toilet: 'toilet' }
const listWords = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`)

function LegCard({ leg, blocked, info, trip, index, tank }: { leg: Leg | undefined; blocked: string | undefined; info: LegInfo | undefined; trip: Trip; index: number; tank: ReturnType<typeof tankStops>[number] | undefined }) {
  const van = useSaved((s) => s.van)
  if (!leg && blocked)
    return (
      <div className="leg">
        <p className="leg-item bad"><TriangleAlert size={22} aria-hidden="true" /> <span>{blocked} Swap {trip.stops[index].name} or {trip.stops[index + 1].name} for a town close by.</span></p>
      </div>
    )
  if (!leg) return <div className="leg"><p className="soft">Route not loaded yet</p></div>
  const low = info?.bridges.filter((b) => b.low) ?? []
  const tight = info?.bridges.filter((b) => !b.low) ?? []
  const breaks = info ? breakLeg(leg, info, trip.maxHours) : []
  const long = leg.hours > trip.maxHours
  return (
    <div className="leg">
      <p><strong>{km(leg.km)}</strong>, {duration(leg.hours)} at the wheel{leg.ferry ? ', with a ferry' : ''}{leg.toll ? ', with tolls' : ''}</p>
      {low.map((b) => (
        <p key={b.id} className="leg-item bad"><HeightSign cm={b.height} size={34} /> <span>Too low for you at km {Math.round(b.atKm)}: {metres(b.height)}, your van is {metres(van.height)}. Check this spot before you go.</span></p>
      ))}
      {tight.length > 0 && !low.length && (
        <p className="leg-item"><HeightSign cm={Math.min(...tight.map((b) => b.height))} size={34} /> <span>{tight.length === 1 ? 'One tight spot' : `${tight.length} tight spots`}, the lowest {metres(Math.min(...tight.map((b) => b.height)))}. You fit with your {metres(van.height)}.</span></p>
      )}
      {tank && (
        <p className="leg-item">
          <NeedSign kind={tank.why.some((w) => w !== 'fresh') ? 'dump' : 'water'} size={32} />
          <span>
            {tank.place ? (
              <>Empty and fill at <a href={link.point(tank.place, tank.place.name || 'Dump station')}>{tank.place.name || (tank.place.kind === 'dump' ? 'this dump station' : 'this water point')}</a>, km {Math.round(tank.place.atKm)}, {km(tank.place.offKm)} from the road. </>
            ) : (
              <>Plan a stop to empty and fill, none is recorded near this road. </>
            )}
            Your {listWords(tank.why.map((w) => TANK_WORDS[w]))} would not last through the next stay.
          </span>
        </p>
      )}
      {long && (
        <div className="breaks">
          <p>That is more than your {duration(trip.maxHours)} a day.{breaks.length ? ' Good places to stop on the way:' : info ? ' No stopover that fits is recorded in the right stretch, so add one yourself.' : ''}</p>
          {breaks.map((s) => (
            <div key={s.id} className="break">
              <SpotSign kind={s.kind} size={32} />
              <a href={link.place(s.id, s)}><strong>{s.name || SLEEP_WORDS[s.kind]}</strong><small>km {Math.round(s.atKm)}, {km(s.offKm)} from the road{plateText(s) ? `, ${plateText(s)}` : ''}</small></a>
              <button
                type="button" className="chip" aria-label={`Add ${s.name || SLEEP_WORDS[s.kind]} as a stop`}
                onClick={() => insertStop({ name: s.name || SLEEP_WORDS[s.kind], lat: s.lat, lon: s.lon, nights: 1, spot: s.id, kind: s.kind, water: fact(s, 'water') || undefined, dump: fact(s, 'dump') || undefined }, index + 1)}
              >
                <Plus size={16} aria-hidden="true" /> Add
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function CountryList({ legs }: { legs: (Leg | undefined)[] }) {
  const codes = useMemo(() => [...new Set(legs.flatMap((l) => (l ? countriesAlong(l.line) : [])))], [legs.map((l) => l?.key).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = codes.map(country).filter((c) => c !== undefined)
  if (!list.length) return null
  return (
    <section className="block">
      <h2>{list.length === 1 ? 'The country' : 'Countries on the way'}</h2>
      <ul className="around">
        {list.map((c) => (
          <li key={c.cc}>
            <a href={link.rules(c.cc)}>
              <StatusSign status={c.status} />
              <span><strong>{c.name}</strong><small>Outside campsites: {STATUS_WORDS[c.status].short.toLowerCase()}. {ROAD_WORDS[c.roads.type]}.</small></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** For a first look at what the planner does. */
const EXAMPLE = [
  { name: 'Salzburg', lat: 47.7981, lon: 13.0465, nights: 0 },
  { name: 'Bled', lat: 46.3684, lon: 14.1146, nights: 2 },
  { name: 'Rovinj', lat: 45.0812, lon: 13.6387, nights: 3 },
]
const showExample = () => changeTrip((t) => ({ ...t, name: 'Example: from the Alps to the sea', stops: EXAMPLE.map((s) => ({ ...s, key: newId() })) }))

function AddStop() {
  const [open, setOpen] = useState(false)
  if (open) return <PlaceSearch label="Add a town, address or coordinates" onClose={() => setOpen(false)} onPick={(p) => { addStop(p); setOpen(false) }} />
  return <button type="button" className="button wide-button" onClick={() => setOpen(true)}><Plus size={20} aria-hidden="true" /> Add a stop</button>
}

export function TripScreen() {
  const trips = useSaved((s) => s.trips)
  const trip = useSaved(currentTrip)
  const van = useSaved((s) => s.van)
  const levels = useSaved((s) => s.levels)
  const { legs, blocked, waiting, error, again } = useRoutes(trip)
  const infos = useLegInfos(legs)
  const done = legs.length > 0 && legs.every((l, i) => l || blocked[i])
  const gap = blocked.some(Boolean)

  // Show the whole trip when it is opened and when its shape changes.
  const shape = trip?.stops.map((s) => s.key).join() ?? ''
  useEffect(() => {
    if (!trip?.stops.length) return
    if (trip.stops.length === 1) return flyTo(trip.stops[0], 10)
    fitBounds(lineBounds([...trip.stops.map((s) => [s.lon, s.lat] as [number, number]), ...legs.flatMap((l) => l?.line ?? [])]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, done])

  if (!trip || !trip.stops.length) {
    return (
      <div className="trip">
        <h1>Plan a trip</h1>
        <p>Add your stops. You get a route that fits the height of your van, places to break long drives, a warning when you would arrive after dark, and the point where you should empty and fill the tanks.</p>
        <AddStop />
        <button type="button" className="button quiet wide-button" onClick={showExample}>Show me an example</button>
        {trips.filter((t) => t.stops.length).length > 0 && <Section title="Your other trips">{trips.filter((t) => t.stops.length).map((t) => <button key={t.id} type="button" className="text-button" onClick={() => saved.set({ trip: t.id })}>{t.name}</button>)}</Section>}
      </div>
    )
  }
  const when = timeline(trip, legs)
  const sum = totals(trip, legs, van)
  const tanks = done && !gap && infos.every(Boolean) ? tankStops(trip, infos, legs, van, levels) : []
  const google = googleTrip(trip.stops)
  const patch = (p: Partial<Trip>) => changeTrip((t) => ({ ...t, ...p }))
  return (
    <div className="trip">
      <h1 className="hidden">Trip</h1>
      <TitleField label="Name of the trip" max={80} value={trip.name} onChange={(name) => patch({ name })} />
      <div className="trip-dates">
        <label>First day<input type="date" value={trip.start} onChange={(e) => e.target.value && patch({ start: e.target.value })} /></label>
        <label>Set off at<input type="time" value={trip.depart} onChange={(e) => e.target.value && patch({ depart: e.target.value })} /></label>
      </div>
      {trip.stops.length > 1 && (
        <dl className="facts-row">
          <div><dt>Distance</dt><dd>{done ? km(sum.km) : '...'}</dd></div>
          <div><dt>Driving</dt><dd>{done ? (sum.hours < 10 ? duration(sum.hours) : `${Math.round(sum.hours)} h`) : '...'}</dd></div>
          <div><dt>Nights</dt><dd>{count(sum.nights)}</dd></div>
          <div><dt>{van.fuel === 'electric' ? 'Power' : 'Fuel'}</dt><dd>{done ? `${Math.round(sum.cost)} €` : '...'}</dd></div>
        </dl>
      )}
      {done && gap && <p className="note"><TriangleAlert size={16} aria-hidden="true" /> The numbers leave out the leg without a road.</p>}
      {waiting && <Waiting>Finding roads for a van {metres(van.height)} high</Waiting>}
      {error && <Problem again={again}>{error}</Problem>}
      <ol className="road">
        {trip.stops.map((s, i) => (
          <li key={s.key}>
            {i > 0 && <LegCard leg={legs[i - 1]} blocked={blocked[i - 1]} info={infos[i - 1]} trip={trip} index={i - 1} tank={tanks.find((t) => t.leg === i - 1)} />}
            <StopCard stop={s} index={i} last={trip.stops.length - 1} when={when[i]} />
          </li>
        ))}
      </ol>
      <AddStop />
      {trip.stops.length > 1 && (
        <>
          <div className="actions">
            <button type="button" className="button quiet" onClick={async () => shareLink(trip.name, `#/t/${await pack(tripToShare(trip))}`)}><Share2 size={18} aria-hidden="true" /> Send to someone</button>
            <button type="button" className="button quiet" disabled={!done} onClick={() => saveFile(`${trip.name.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'trip'}.gpx`, toGpx(trip.name, trip.stops, legs.flatMap((l) => (l ? [l.line] : []))), 'application/gpx+xml')}><Download size={18} aria-hidden="true" /> GPX file</button>
            {google && <a className="button quiet" href={google} target="_blank" rel="noreferrer"><ExternalLink size={18} aria-hidden="true" /> Google Maps</a>}
          </div>
          <p className="note"><TriangleAlert size={16} aria-hidden="true" /> Google Maps ignores the height of your van. The route here avoids recorded height limits, but not every bridge is recorded, so trust the signs.</p>
        </>
      )}
      <CountryList legs={legs} />
      <Section title="Route options">
        <Switch label="Avoid toll roads" on={trip.avoidTolls} onChange={(avoidTolls) => patch({ avoidTolls })} />
        <Switch label="Avoid motorways" on={trip.avoidMotorways} onChange={(avoidMotorways) => patch({ avoidMotorways })} />
        <NumberField label="Longest drive in a day" unit="hours" min={1} max={14} value={trip.maxHours} onChange={(maxHours) => patch({ maxHours })} />
        <p className="soft"><Fuel size={16} aria-hidden="true" /> {van.consumption} {van.fuel === 'electric' ? 'kWh' : 'l'} per 100 km at {van.fuelPrice} €. <a href={link.van()}>Change</a></p>
      </Section>
      <Section title="All trips" note={trips.length > 1 ? String(trips.length) : undefined}>
        {trips.map((t) => (
          <div key={t.id} className="trip-row">
            <button type="button" className="text-button" aria-current={t.id === trip.id} onClick={() => saved.set({ trip: t.id })}>{t.name}</button>
            <button
              type="button" className="icon-button" aria-label={`Delete ${t.name}`}
              onClick={() => {
                const { trips: before, trip: active } = saved.get()
                const rest = before.filter((x) => x.id !== t.id)
                saved.set({ trips: rest, trip: active === t.id ? (rest[0]?.id ?? null) : active })
                toast(`${t.name} deleted`, { label: 'Undo', run: () => saved.set({ trips: before, trip: active }) })
              }}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
        <button type="button" className="button quiet" onClick={() => { const t = newTrip(`Trip ${trips.length + 1}`); saved.set({ trips: [...trips, t], trip: t.id }) }}><Plus size={18} aria-hidden="true" /> New trip</button>
      </Section>
    </div>
  )
}

/** Somebody sent a link with a trip inside. It is only stored if you say so. */
export function SharedTrip({ data }: { data: string }) {
  const [trip, setTrip] = useState<Trip | null | 'broken'>(null)
  useEffect(() => {
    unpack(data).then((d) => setTrip(tripFromShare(d) ?? 'broken'), () => setTrip('broken'))
  }, [data])
  useEffect(() => {
    if (trip && trip !== 'broken' && trip.stops.length > 1) fitBounds(lineBounds(trip.stops.map((s) => [s.lon, s.lat])))
  }, [trip])
  if (!trip) return <Waiting>Opening the trip</Waiting>
  if (trip === 'broken')
    return (
      <div className="trip">
        <h1>This link is incomplete</h1>
        <p>Some messengers cut long links. Ask for the link again, or for the GPX file.</p>
        <a className="button" href={link.map}>Open the map</a>
      </div>
    )
  return (
    <div className="trip">
      <h1>{trip.name}</h1>
      <p>Somebody shared this trip with you: {plural(trip.stops.length, 'stop')}, {plural(trip.stops.reduce((n, s) => n + s.nights, 0), 'night')}.</p>
      <ol className="road">
        {trip.stops.map((s, i) => <li key={s.key}><div className="stop"><TownSign>{s.name}</TownSign><p className="stop-when">{s.nights ? plural(s.nights, 'night') : i ? 'Just passing through' : 'Start'}</p></div></li>)}
      </ol>
      <div className="actions">
        <button
          type="button" className="button"
          onClick={() => {
            saved.set((s) => ({ trips: [...s.trips, trip], trip: trip.id }))
            live.set({ sheet: 'mid' })
            go(link.trip)
          }}
        >
          Open as my trip
        </button>
        <a className="button quiet" href={link.map}><X size={18} aria-hidden="true" /> No thanks</a>
      </div>
      <p className="note">The route is then calculated for your own van.</p>
    </div>
  )
}
