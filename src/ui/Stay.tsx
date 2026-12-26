/** Two questions about a place: how will the night be, and how long can I stay? */
import { CloudLightning, CloudRain, Snowflake, Sun, ThermometerSun, Wind } from 'lucide-react'
import { useMemo } from 'react'
import { clock, day, days, degrees, km, percent } from '../lib/format'
import { compassWord } from '../lib/geo'
import { explain, RESOURCE_WORDS, simulate, usesGas, type Resource, type Stay } from '../lib/stay'
import { localHour, nightOf, skyWord, type Tip, type Weather } from '../lib/weather'
import type { Levels } from '../lib/van'
import { link } from '../state/nav'
import { saved, useSaved } from '../state/store'
import { Choice, Section, Slider } from './bits'
import { LineChart, niceTicks } from './charts'

const TIP_ICONS: Record<Tip['kind'], typeof Wind> = {
  cold: Snowflake, snow: Snowflake, wind: Wind, storm: CloudLightning, rain: CloudRain, heat: ThermometerSun, sun: Sun,
}
const HOUR = 3_600_000

export function Tonight({ weather: w, surface }: { weather: Weather; surface?: string }) {
  const van = useSaved((s) => s.van)
  const n = useMemo(() => nightOf(w, Date.now(), van, surface), [w, van, surface])
  if (!n) return null
  const temps = n.hours.map((h) => h.temp)
  const low = Math.floor((Math.min(...temps) - 1) / 2) * 2
  const high = Math.max(low + 6, Math.ceil((Math.max(...temps) + 1) / 2) * 2)
  const sky = skyWord(n.hours.reduce((worst, h) => Math.max(worst, h.code), 0))
  const amount = n.snow >= 0.5 ? `, about ${Math.round(n.snow) || 1} cm of snow` : n.rain >= 0.5 ? `, ${Math.round(n.rain)} mm${/rain|drizzle|shower/i.test(sky) ? '' : ' of rain'}` : ''
  return (
    <section className="block">
      <h2>Tonight</h2>
      <p className="lead">
        Down to <strong>{degrees(n.low.temp)}</strong> at {clock(n.low.t, w.zone)}. {sky}{amount}.
      </p>
      <LineChart
        title={`Temperature tonight, lowest ${degrees(n.low.temp)} at ${clock(n.low.t, w.zone)}`}
        points={n.hours.map((h) => ({ t: h.t, v: h.temp }))} low={low} high={high} ticks={niceTicks(low, high)}
        format={degrees} height={138} mark={{ t: n.low.t, v: n.low.temp }}
        limit={low < 0 && high > 0 ? { v: 0, text: 'freezing' } : undefined}
        times={n.hours.filter((h) => localHour(w, h.t) % 3 === 0).map((h) => ({ t: h.t, text: clock(h.t, w.zone) }))}
        readTime={(t) => clock(t, w.zone)}
      />
      <dl className="facts-row">
        <div><dt>Gusts</dt><dd>{Math.round(n.gust.gust)} km/h</dd><dd className="soft">from the {compassWord(n.gust.dir)}</dd></div>
        <div><dt>Sunset</dt><dd>{n.sunset ? clock(n.sunset, w.zone) : 'none'}</dd></div>
        <div><dt>Sunrise</dt><dd>{n.sunrise ? clock(n.sunrise, w.zone) : 'none'}</dd>{n.sunriseDirection && <dd className="soft">in the {n.sunriseDirection}</dd>}</div>
      </dl>
      {n.tips.length > 0 && (
        <ul className="tips">
          {n.tips.map((t) => {
            const Icon = TIP_ICONS[t.kind]
            return <li key={t.text}><Icon size={20} aria-hidden="true" /> {t.text}</li>
          })}
        </ul>
      )}
      <Section title="Hour by hour">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Time</th><th>°C</th><th>Rain</th><th>Gusts</th><th>Sky</th></tr></thead>
            <tbody>
              {n.hours.map((h) => (
                <tr key={h.t}>
                  <th scope="row">{clock(h.t, w.zone)}</th>
                  <td>{Math.round(h.temp)}</td>
                  <td>{h.rain ? `${h.rain.toFixed(1)} mm` : ''}</td>
                  <td>{Math.round(h.gust)} km/h</td>
                  <td>{skyWord(h.code)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </section>
  )
}

function Bars({ stay, zone }: { stay: Stay; zone?: string }) {
  const { start, until, resources } = stay
  const longest = Math.max(...resources.map((r) => r.ends ?? 0))
  const span = Math.min(until - start, Math.max(5 * 24 * HOUR, Math.min(14 * 24 * HOUR, (longest - start) * 1.08)))
  const total = span / (24 * HOUR)
  const marks = Array.from({ length: Math.floor(total) }, (_, i) => i + 1).filter((d) => d % (total > 8 ? 3 : 1) === 0)
  return (
    <div className="bars" role="table" aria-label="How long each supply lasts">
      {resources.map((r: Resource, i) => {
        const hours = r.ends ? (r.ends - start) / HOUR : null
        const width = hours === null ? 100 : Math.min(100, (hours * HOUR * 100) / span)
        return (
          <div key={r.id} role="row" className={hours === null ? 'bar open' : i === 0 ? 'bar first' : 'bar'}>
            <span role="rowheader">{RESOURCE_WORDS[r.id].name}</span>
            <span className="bar-track" aria-hidden="true"><span style={{ width: `${Math.max(1.5, width)}%` }} /></span>
            <span role="cell" title={r.ends ? `${day(r.ends, zone)} ${clock(r.ends, zone)}` : undefined}>
              {hours === null ? `over ${Math.floor((until - start) / (24 * HOUR))} days` : days(hours)}
            </span>
          </div>
        )
      })}
      <div className="bar-axis" aria-hidden="true">
        <span />
        <span className="bar-days">{marks.map((d) => <i key={d} style={{ left: `${(d / total) * 100}%` }}>{d}</i>)}</span>
        <span>days</span>
      </div>
    </div>
  )
}

const LEVELS: { id: keyof Levels; label: string; has: (v: ReturnType<typeof saved.get>['van']) => boolean }[] = [
  { id: 'battery', label: 'Battery', has: () => true },
  { id: 'fresh', label: 'Fresh water', has: (v) => v.freshLitres > 0 },
  { id: 'grey', label: 'Waste water', has: (v) => v.greyLitres > 0 },
  { id: 'toilet', label: 'Toilet', has: (v) => v.toilet !== 'none' && v.toiletLitres > 0 },
  { id: 'gas', label: 'Gas', has: usesGas },
  { id: 'fuel', label: 'Fuel tank', has: () => true },
]

export function LevelSliders() {
  const van = useSaved((s) => s.van)
  const levels = useSaved((s) => s.levels)
  const size: Partial<Record<keyof Levels, number>> = { fresh: van.freshLitres, grey: van.greyLitres, toilet: van.toiletLitres, fuel: van.fuelTank }
  return (
    <div className="levels">
      {LEVELS.filter((l) => l.has(van)).map(({ id, label }) => (
        <Slider
          key={id} label={label} value={levels[id]}
          text={size[id] && van.fuel !== 'electric' ? `${percent(levels[id])}, ${Math.round(levels[id] * size[id]!)} l` : percent(levels[id])}
          onChange={(v) => saved.set((s) => ({ levels: { ...s.levels, [id]: v } }))}
        />
      ))}
      <button type="button" className="text-button" onClick={() => saved.set((s) => ({ levels: { ...s.levels, battery: 1, fresh: 1, grey: 0, toilet: 0 } }))}>
        Everything filled, emptied and charged
      </button>
    </div>
  )
}

/** One line per day: what the sun brings and what the van uses. */
function dayTable(stay: Stay, w: Weather) {
  const rows = new Map<string, { t: number; sun: number; use: number; soc: number }>()
  for (const p of stay.curve.slice(1)) {
    const name = day(p.t - HOUR, w.zone)
    const r = rows.get(name) ?? { t: p.t, sun: 0, use: 0, soc: 0 }
    r.sun += p.solar
    r.use += p.use
    r.soc = p.soc
    rows.set(name, r)
  }
  return [...rows.entries()].slice(0, 8)
}

export function HowLong({ weather: w, blind = false, maxStay, dumpKm, waterKm }: {
  weather: Weather
  /** There is no forecast, the weather is a stand-in. */
  blind?: boolean
  maxStay?: { hours: number; why: string } | null
  dumpKm?: number
  waterKm?: number
}) {
  const van = useSaved((s) => s.van)
  const levels = useSaved((s) => s.levels)
  const sky = useSaved((s) => s.sky)
  const chosen = useSaved((s) => s.vanChosen)
  const start = Math.floor(Date.now() / (10 * 60_000)) * 10 * 60_000
  const stay = useMemo(() => simulate(van, levels, w, { start, sky, maxStay: maxStay?.hours }), [van, levels, w, start, sky, maxStay?.hours])
  const words = useMemo(() => stay && explain(stay, van, levels, w, { start, sky, maxStay: maxStay?.hours }, maxStay?.why), [stay, van, levels, w, start, sky, maxStay?.hours, maxStay?.why])
  if (!stay) return null
  const needsDump = words?.errand.some((id) => id === 'toilet' || id === 'grey')
  const needsTap = words?.errand.includes('fresh')
  const shown = stay.curve.filter((p) => p.t <= stay.start + 7 * 24 * HOUR)
  const lowest = shown.reduce((a, b) => (b.soc < a.soc ? b : a))
  return (
    <section className="block">
      <h2>How long can you stay?</h2>
      {words ? (
        <>
          <p className="hero-number">Until {words.until}</p>
          <p className="lead">
            {words.text}
            {needsDump && dumpKm !== undefined && ` The nearest dump station is ${km(dumpKm)} away.`}
            {needsTap && waterKm !== undefined && ` The nearest tap is ${km(waterKm)} away.`}
          </p>
        </>
      ) : (
        <>
          <p className="hero-number">{blind ? 'Longer than two weeks' : 'Longer than the forecast'}</p>
          <p className="lead">Nothing runs out in the next {Math.floor((stay.until - stay.start) / (24 * HOUR))} days.</p>
        </>
      )}
      <Bars stay={stay} zone={w.zone} />
      <p className="note">
        {chosen ? 'Calculated for your van' : 'Calculated for a typical 6 m van'} and {van.people === 1 ? 'one person' : `${van.people} people`}{blind ? ', without sun and without heating, because there is no forecast.' : ' with the forecast for this spot.'}{' '}
        <a href={link.van()}>{chosen ? 'Change the van' : 'Set your own van'}</a>
      </p>
      <Section title="What is in your tanks now?" note={words ? undefined : 'Full'}>
        <LevelSliders />
        <h3>Sun on the roof</h3>
        <Choice label="Sun on the roof" value={sky} onChange={(v) => saved.set({ sky: v })} options={[[1, 'Open sky'], [0.5, 'Some trees'], [0.15, 'Full shade']]} />
      </Section>
      <Section title="Battery over the next days" note={`lowest ${percent(lowest.soc)}`}>
        <LineChart
          title={`Battery level, lowest ${percent(lowest.soc)} on ${day(lowest.t, w.zone)}`} area
          points={shown.map((p) => ({ t: p.t, v: p.soc }))} low={0} high={1} ticks={[0, 0.5, 1]} format={percent}
          limit={{ v: stay.floor, text: `${percent(stay.floor)} reserve` }}
          times={shown.filter((p) => localHour(w, p.t) === 12).map((p) => ({ t: p.t, text: new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: w.zone }).format(p.t) }))}
          readTime={(t) => `${day(t, w.zone)} ${clock(t, w.zone)}`}
        />
        <div className="table-wrap">
          <table>
            <thead><tr><th>Day</th><th>Sun brings</th><th>You use</th><th>Battery</th></tr></thead>
            <tbody>
              {dayTable(stay, w).map(([name, r]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{Math.round(r.sun)} Wh</td>
                  <td>{Math.round(r.use)} Wh</td>
                  <td>{percent(r.soc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </section>
  )
}
