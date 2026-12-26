/** Everything about one place, whether it is a known stopover or any point on the map. */
import { BookOpen, CalendarCheck, Check, CircleHelp, Clock, Coins, Copy, ExternalLink, Hourglass, Navigation, Phone, Plus, Share2, Star, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { acrossTheBorder, countryAt, country, STATUS_WORDS, type Country } from '../lib/countries'
import { boundsAround, distanceKm, type LatLon } from '../lib/geo'
import { count, km, monthWord } from '../lib/format'
import { parseStay, readableHours } from '../lib/hours'
import { nameOf } from '../lib/search'
import { navigation, newId, today } from '../lib/share'
import {
  fact, findSpot, limitsIn, osmUrl, servicesNear, serviceFact, SERVICE_WORDS, SLEEP_WORDS, type Near, type Service, type ServiceKind, type SleepFact, type Spot,
} from '../lib/spots'
import { fit, metres, tooLow } from '../lib/van'
import { getWeather, withoutForecast } from '../lib/weather'
import { plateText, priceNote } from '../lib/filter'
import { showChosen } from '../map/feeds'
import { reveal } from '../map/map'
import { go, link } from '../state/nav'
import { changeTrip, live, saved, toast, useLive, useSaved } from '../state/store'
import { BackRow, Problem, useLoad, Waiting } from './bits'
import { NeedSign, SpotSign, StatusSign, TownSign } from './signs'
import { HowLong, Tonight } from './Stay'

const NEAR_KINDS: ServiceKind[] = ['dump', 'water', 'toilets', 'shower', 'laundry', 'lpg', 'bottles', 'repair']

export async function shareLink(title: string, hash: string) {
  const url = new URL(hash, location.href).href
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    await navigator.share({ title, url }).catch(() => undefined)
    return
  }
  await copy(url, 'Link copied')
}
export async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    prompt('Copy this:', text)
  }
}

/** One line about the place: good, bad, or neither. A question mark means that nobody has recorded it. */
function Verdict({ good = null, icon, children }: { good?: boolean | null; icon?: LucideIcon; children: ReactNode }) {
  const Icon = icon ?? (good === null ? CircleHelp : good ? Check : TriangleAlert)
  return (
    <li className={good === null ? '' : good ? 'good' : 'bad'}>
      <Icon size={20} aria-hidden="true" /> <span>{children}</span>
    </li>
  )
}

function Price({ spot }: { spot: Spot }) {
  if (fact(spot, 'fee') === false) return <Verdict good>Free of charge</Verdict>
  if (spot.charge) return <Verdict icon={Coins}>{plateText(spot) ? '' : 'Price: '}{priceNote(spot)}</Verdict>
  return <Verdict>{fact(spot, 'fee') ? 'Costs money, the price is not recorded' : 'Nothing recorded about the price'}</Verdict>
}

function Navigate({ p, name, low }: { p: LatLon; name: string; low: number }) {
  const [open, setOpen] = useState(false)
  const van = useSaved((s) => s.van)
  const android = /Android/i.test(navigator.userAgent)
  return (
    <>
      <button type="button" className="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Navigation size={19} aria-hidden="true" /> Drive there
      </button>
      {open && (
        <div className="navigate">
          <a href={navigation.google(p)} target="_blank" rel="noreferrer">Google Maps</a>
          <a href={navigation.apple(p)} target="_blank" rel="noreferrer">Apple Maps</a>
          {android && <a href={navigation.other(p, name)}>Other app</a>}
          <button type="button" onClick={() => copy(`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, 'Coordinates copied')}><Copy size={16} aria-hidden="true" /> Coordinates</button>
          <p>
            These apps do not know that your van is {metres(van.height)} high.
            {low > 0 ? ` There ${low === 1 ? 'is a lower bridge or bar' : `are ${low} lower bridges or bars`} within 3 km; the red rings on the map show where.` : ' Add the place to a trip to get a route for that height.'}
          </p>
        </div>
      )}
    </>
  )
}

function Around({ list }: { list: Near<Service>[] }) {
  const best = NEAR_KINDS.map((kind) => list.find((s) => s.kind === kind && (kind !== 'water' || serviceFact(s, 'drinkable') !== false))).filter((x): x is Near<Service> => Boolean(x))
  if (!best.length) return <p className="soft">No services recorded within 15 km.</p>
  return (
    <ul className="around">
      {best.map((s) => {
        const free = serviceFact(s, 'fee')
        return (
          <li key={s.kind}>
            <a href={link.point(s, s.name || SERVICE_WORDS[s.kind])}>
              <NeedSign kind={s.kind} size={30} />
              <span>
                <strong>{SERVICE_WORDS[s.kind]}</strong>
                {(s.name || free !== null) && <small>{[s.name, free === false ? 'free' : free ? 'costs money' : ''].filter(Boolean).join(', ')}</small>}
              </span>
              <em>{km(s.km)}</em>
            </a>
          </li>
        )
      })}
    </ul>
  )
}

export function RuleCard({ c, official }: { c: Country; official: boolean }) {
  return (
    <a className="rule-card" href={link.rules(c.cc)}>
      <StatusSign status={c.status} size={36} />
      <span>
        <strong>{c.name}: {STATUS_WORDS[c.status].long.toLowerCase()}</strong>
        <small>{official ? 'This is an official place to stay, so the rule for free overnight stays does not matter here.' : c.short}</small>
      </span>
    </a>
  )
}

/** Longest stay the place or the country allows, if there is a number for it. */
function allowed(spot: Spot | null, c: Country | undefined, official: boolean): { hours: number; why: string } | null {
  const sign = parseStay(spot?.maxstay)
  if (sign) return { hours: sign, why: `the longest allowed stay (${spot!.maxstay}) is over` }
  if (official || !c) return null
  if (c.cc === 'PT') return { hours: 48, why: 'the 48 hours that Portugal allows in one municipality are over' }
  if (c.status === 'rest') return { hours: 24, why: `the one night that ${c.name} allows for resting is over` }
  return null
}

const FACTS: [SleepFact, string][] = [
  ['power', 'Electricity'], ['water', 'Drinking water'], ['dump', 'Dump station'], ['toilets', 'Toilets'], ['shower', 'Shower'], ['wifi', 'Internet'], ['dog', 'Dogs'],
]

export function PlaceSheet({ id, at, name: givenName }: { id: string | null; at: LatLon; name: string }) {
  const key = `${at.lat.toFixed(5)},${at.lon.toFixed(5)}`
  const van = useSaved((s) => s.van)
  const me = useLive((l) => l.me)
  const isSaved = useSaved((s) => s.places.some((p) => p.id === (id ?? key)))
  const place = useLoad(id ? `${id}@${key}` : null, async () => ({ spot: (await findSpot(id!, at)) ?? null }))
  const named = useLoad(id || givenName ? null : key, () => nameOf(at))
  const weather = useLoad(key, () => getWeather(at))
  const around = useLoad(key, () => servicesNear(at, 15))
  const bridges = useLoad(`${key}/${van.height}`, () => limitsIn(boundsAround(at, 3)).then((l) => l.filter((x) => tooLow(van, x.height)).length))

  const calm = useMemo(() => withoutForecast(), [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const spot = place.data?.spot ?? null
  const gone = place.data !== null && !spot
  const kind = spot?.kind
  useEffect(() => {
    showChosen(at, spot)
    reveal(at)
    return () => showChosen(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, spot?.id])

  const name = spot?.name || givenName || named.data?.name || (spot ? SLEEP_WORDS[spot.kind] : id ? 'Place to stay' : 'Point on the map')
  const c = country(countryAt(at))
  const beyond = country(acrossTheBorder(at, countryAt(at)))
  const official = spot?.kind === 'stopover' || spot?.kind === 'campsite'
  const f = spot ? fit(van, spot, new Date()) : null
  const limit = allowed(spot, c, official)
  const old = spot?.edited && spot.edited < new Date().getFullYear() * 100 - 300

  const toggleSaved = () => {
    const pid = id ?? key
    saved.set((s) => ({
      places: isSaved ? s.places.filter((p) => p.id !== pid) : [...s.places, { id: pid, name, kind, lat: at.lat, lon: at.lon, note: '', added: Date.now() }],
    }))
    toast(isSaved ? 'Removed from your saved places' : 'Saved. You find it in the search and when you add a stop.')
  }
  const addToTrip = () => {
    changeTrip((t) => ({
      ...t,
      stops: [...t.stops, {
        key: newId(), name, lat: at.lat, lon: at.lon, nights: 1, ...(id ? { spot: id, kind } : {}),
        ...(spot && fact(spot, 'water') ? { water: true } : {}), ...(spot && fact(spot, 'dump') ? { dump: true } : {}),
      }],
    }))
    toast(`${name} is now a stop of your trip`, { label: 'Open the trip', run: () => go(link.trip) })
  }
  const slept = () => {
    const entry = { id: newId(), date: today(), title: name, text: '', slept: true, photos: [], place: { name, lat: at.lat, lon: at.lon, cc: countryAt(at) } }
    saved.set((s) => ({ journal: [entry, ...s.journal] }))
    live.set({ sheet: 'top' })
    go(link.journal(entry.id))
  }

  return (
    <article className="place">
      <BackRow>
        <span className="spacer" />
        <button type="button" className="icon-button" aria-pressed={isSaved} onClick={toggleSaved} aria-label={isSaved ? 'Remove from saved places' : 'Save this place'}>
          <Star size={22} fill={isSaved ? 'currentColor' : 'none'} />
        </button>
        <button type="button" className="icon-button" onClick={() => shareLink(name, id ? link.place(id, at) : link.point(at, name))} aria-label="Share this place"><Share2 size={21} /></button>
        <button type="button" className="icon-button" onClick={() => go(link.map)} aria-label="Close"><X size={23} /></button>
      </BackRow>
      <header className="place-head">
        {spot || id ? <SpotSign kind={kind ?? 'stopover'} size={54} no={f?.ok === false} /> : null}
        <div>
          {spot || id ? <h1>{name}</h1> : <h1><TownSign>{name}</TownSign></h1>}
          <p className="soft">
            {[spot ? SLEEP_WORDS[spot.kind] : named.data?.where || '', me ? `${km(distanceKm(me, at))} from you` : '', c?.name].filter(Boolean).join(', ')}
          </p>
        </div>
      </header>

      {id && place.error && <Problem again={place.again}>The details did not load. {place.error}</Problem>}
      {gone && <p className="soft">This place is no longer in OpenStreetMap. It may have closed, so look for another one nearby.</p>}

      {spot && f && (
        <ul className="verdicts">
          <Verdict good={f.ok}>{f.why[0]}</Verdict>
          {f.open !== 'unknown' && <Verdict good={f.open === 'open'}>{f.open === 'open' ? 'Open at this time of year' : 'Closed at this time of year'}{spot.hours ? ` (${readableHours(spot.hours)})` : ''}</Verdict>}
          {f.open === 'unknown' && <Verdict icon={spot.hours ? Clock : undefined}>{spot.hours ? `Opening times: ${spot.hours}` : 'No opening times recorded'}</Verdict>}
          <Price spot={spot} />
          {spot.maxstay && <Verdict icon={Hourglass}>Longest stay: {spot.maxstay}</Verdict>}
          {fact(spot, 'reservation') && <Verdict icon={CalendarCheck}>Only with a reservation</Verdict>}
          {old && <Verdict>These details are from {monthWord(spot.edited!)}. Better call or check the website.</Verdict>}
        </ul>
      )}
      <div className="actions">
        <Navigate p={at} name={name} low={bridges.data ?? 0} />
        <button type="button" className="button quiet" onClick={addToTrip}><Plus size={19} aria-hidden="true" /> Add to trip</button>
        <button type="button" className="button quiet" onClick={slept}><BookOpen size={18} aria-hidden="true" /> I slept here</button>
      </div>

      {weather.data || weather.error ? (
        <HowLong
          weather={weather.data ?? calm} blind={!weather.data} maxStay={limit}
          dumpKm={around.data?.find((s) => s.kind === 'dump')?.km} waterKm={around.data?.find((s) => s.kind === 'water')?.km}
        />
      ) : (
        <Waiting>Loading the forecast</Waiting>
      )}
      {weather.data && <Tonight weather={weather.data} surface={spot?.surface} />}
      {weather.error && (
        <section className="block">
          <h2>Tonight</h2>
          <Problem again={weather.again}>{navigator.onLine ? 'The weather service does not answer right now.' : 'You are offline, and the forecast for this place was not loaded before.'}</Problem>
        </section>
      )}

      {spot && (
        <section className="block">
          <h2>What is there</h2>
          <ul className="has">
            {FACTS.map(([k, label]) => {
              const v = fact(spot, k)
              return <li key={k} className={v === null ? 'unknown' : v ? 'yes' : 'no'}>{v === null ? <CircleHelp size={17} /> : v ? <Check size={17} /> : <X size={17} />} {label}<span className="hidden">{v === null ? ': not recorded' : v ? ': yes' : ': no'}</span></li>
            })}
          </ul>
          <dl className="details">
            {spot.capacity && <div><dt>Pitches</dt><dd>{count(spot.capacity)}</dd></div>}
            {spot.surface && <div><dt>Ground</dt><dd>{spot.surface.replace(/_/g, ' ')}</dd></div>}
            {spot.maxHeight && <div><dt>Height limit</dt><dd>{metres(spot.maxHeight * 100)}</dd></div>}
            {spot.maxLength && <div><dt>Length limit</dt><dd>{metres(spot.maxLength * 100)}</dd></div>}
            {spot.maxWeight && <div><dt>Weight limit</dt><dd>{spot.maxWeight} t</dd></div>}
          </dl>
          <p className="links">
            {spot.web && <a href={spot.web} target="_blank" rel="noreferrer nofollow"><ExternalLink size={17} aria-hidden="true" /> Website</a>}
            {spot.phone && <a href={`tel:${spot.phone.replace(/[^+\d]/g, '')}`}><Phone size={17} aria-hidden="true" /> {spot.phone}</a>}
          </p>
        </section>
      )}

      <section className="block">
        <h2>Around here</h2>
        {around.data ? <Around list={around.data} /> : around.error ? <Problem again={around.again}>The services around did not load.</Problem> : <Waiting>Looking around</Waiting>}
      </section>

      {c && (
        <section className="block">
          <h2>The rule in this country</h2>
          <RuleCard c={c} official={Boolean(official)} />
          {beyond && <p className="note">The border is less than two kilometres away. Check on which side you are: <a href={link.rules(beyond.cc)}>rules in {beyond.name}</a></p>}
        </section>
      )}
      <p className="note">
        The data comes from volunteers and can be out of date. A sign on the spot always wins.
        {spot && <> Last edited {spot.edited ? monthWord(spot.edited) : 'at an unknown date'}. <a href={osmUrl(spot.id)} target="_blank" rel="noreferrer">Correct it on OpenStreetMap</a></>}
      </p>
    </article>
  )
}
