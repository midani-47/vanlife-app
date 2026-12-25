/** Where is sleeping in a parked van allowed? One page per country, with sources. */
import { ExternalLink } from 'lucide-react'
import { useEffect } from 'react'
import { COUNTRIES, country, countryAt, countryBounds, ROAD_WORDS, RULES_CHECKED, STATUS_WORDS, type Country, type Status } from '../lib/countries'
import { fitBounds } from '../map/map'
import { link } from '../state/nav'
import { useLive } from '../state/store'
import { BackRow } from './bits'
import { BorderSign, StatusSign } from './signs'

const EUROPE = { w: -11, e: 32, s: 36, n: 66 }

const ORDER: Status[] = ['ok', 'rest', 'local', 'no']
const CERTAINTY: Record<Country['certainty'], string> = {
  high: 'Backed by official pages or motoring clubs.',
  medium: 'One good source, or several that agree on the main point but not on every detail.',
  low: 'Thin or contradicting sources. Ask locally before you rely on it.',
}

function CountryPage({ c }: { c: Country }) {
  return (
    <article className="rules">
      <BackRow to={link.rules()}>All countries</BackRow>
      <BorderSign country={c} />
      <h1>{c.name}</h1>
      <div className="status-line"><StatusSign status={c.status} size={44} /><p><strong>{STATUS_WORDS[c.status].long}</strong><br />{c.short}</p></div>
      <p>{c.detail}</p>
      <dl className="details">
        {c.fine && <div><dt>Fine</dt><dd>{c.fine}</dd></div>}
        <div>
          <dt>Roads</dt>
          <dd>{ROAD_WORDS[c.roads.type]}. {c.roads.note} <a href={c.roads.url} target="_blank" rel="noreferrer">Official page</a></dd>
        </div>
      </dl>
      <h2>Where this comes from</h2>
      <p>{CERTAINTY[c.certainty]} Read on {RULES_CHECKED}. This is a summary, not legal advice, and a sign on the spot always wins.</p>
      {c.conflict && <p className="note">{c.conflict}</p>}
      <ul className="sources">
        {c.sources.map((s, i) => (
          <li key={i}>
            <blockquote>{s.quote}</blockquote>
            <a href={s.url} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true" /> {s.publisher}{s.date !== 'undated' ? `, ${s.date}` : ''}</a>
          </li>
        ))}
      </ul>
    </article>
  )
}

export function RulesScreen({ cc }: { cc: string }) {
  const center = useLive((l) => l.center)
  const c = country(cc)
  // The map shows what the panel is about: one country, or all of them.
  useEffect(() => fitBounds(countryBounds(cc) ?? EUROPE, 6.5, 14), [cc])
  if (c) return <CountryPage c={c} />
  const here = center ? country(countryAt(center)) : undefined
  return (
    <div className="rules">
      <h1>Sleeping outside campsites</h1>
      <p>In most of Europe sleeping in a parked van and camping are two different things. You stay on the parking side of that line when the wheels stand on the ground, nothing is outside, you leave the next day, and nobody can tell you were there.</p>
      {here && (
        <a className="rule-card" href={link.rules(here.cc)}>
          <StatusSign status={here.status} size={36} />
          <span><strong>On the map now: {here.name}</strong><small>{here.short}</small></span>
        </a>
      )}
      {ORDER.map((status) => (
        <section key={status} className="block">
          <h2 className="status-head"><StatusSign status={status} /> {STATUS_WORDS[status].long}</h2>
          <ul className="countries">
            {COUNTRIES.filter((x) => x.status === status).map((x) => (
              <li key={x.cc}><a href={link.rules(x.cc)}>{x.name}{x.certainty === 'low' && <span title="Thin sources" aria-label="thin sources"> ?</span>}</a></li>
            ))}
          </ul>
        </section>
      ))}
      <p className="note">A question mark means that the sources are thin or contradict each other. All pages were read on {RULES_CHECKED}.</p>
    </div>
  )
}
