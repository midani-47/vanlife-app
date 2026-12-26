/** Offline areas, saved places, backup, appearance, and who is behind all this. */
import { Download, FolderInput, Smartphone, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { config } from '../config'
import { count, dateWord, plural, reason, size } from '../lib/format'
import { fitBounds } from '../map/map'
import { getPhoto, putPhoto, toDataUrl } from '../lib/photos'
import { DETAIL_WORDS, hasData, planArea, removeArea, saveArea } from '../lib/offline'
import { newId, saveFile, today } from '../lib/share'
import { loadMeta } from '../lib/spots'
import { link } from '../state/nav'
import { repair, saved, toast, useLive, useSaved, type Saved } from '../state/store'
import { BackRow, Choice, Problem, Section, Switch, useLoad } from './bits'

type InstallEvent = Event & { prompt: () => Promise<void> }
let installEvent: InstallEvent | null = null
if (typeof window !== 'undefined')
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    installEvent = e as InstallEvent
  })

const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const apple = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

function Install() {
  if (installed()) return null
  return (
    <section className="block">
      <h2>Put it on your phone</h2>
      {installEvent ? (
        <button type="button" className="button" onClick={() => void installEvent!.prompt()}><Smartphone size={19} aria-hidden="true" /> Install the app</button>
      ) : apple() ? (
        <p>Tap the share button in Safari, then "Add to Home Screen". Do this before you save areas or write a journal: Safari deletes the data of websites you have not opened for seven days, but not of apps on the home screen.</p>
      ) : (
        <p>Open the browser menu and choose "Install" or "Add to home screen". The app then opens without a browser around it, also without a connection.</p>
      )}
    </section>
  )
}

function Offline() {
  const bounds = useLive((l) => l.bounds)
  const town = useLive((l) => l.town)
  const areas = useSaved((s) => s.areas)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [error, setError] = useState('')
  const stop = useRef<AbortController | null>(null)
  const plan = bounds && planArea(bounds)
  useEffect(() => () => stop.current?.abort(), [])

  const save = async () => {
    if (!bounds || !plan) return
    setError('')
    stop.current = new AbortController()
    setProgress([0, plan.tiles])
    try {
      if (!(await hasData(bounds))) throw new Error('There are no places in this area. Move the map first.')
      await navigator.storage?.persist?.()
      const done = await saveArea(bounds, plan.maxZoom, (a, b) => setProgress([a, b]), stop.current.signal)
      saved.set((s) => ({ areas: [{ id: newId(), name: town || 'Area', bounds, maxZoom: plan.maxZoom, saved: Date.now(), ...done }, ...s.areas] }))
      toast('Saved. This area now works without a connection.')
    } catch (e) {
      if (!stop.current.signal.aborted) setError(reason(e))
    }
    setProgress(null)
  }
  return (
    <section className="block">
      <h2>Use it without a connection</h2>
      <p>Move the map to the area you need, then save it here. You get the map and all places, water points and low bridges in it. Forecasts and new routes still need a connection.</p>
      {progress ? (
        <>
          <progress value={progress[0]} max={progress[1]} aria-label="Saving the area" />
          <p className="soft">{count(progress[0])} of {count(progress[1])} pieces</p>
          <button type="button" className="button quiet" onClick={() => stop.current?.abort()}>Stop</button>
        </>
      ) : plan ? (
        <>
          <button type="button" className="button" onClick={save}><Download size={19} aria-hidden="true" /> Save the map around {town || 'here'}</button>
          <p className="soft">The map now shows an area that can be saved with {DETAIL_WORDS(plan.maxZoom)}.{plan.maxZoom < 14 && ' Zoom in for more detail.'}</p>
        </>
      ) : (
        <p className="soft">The map shows too large an area. Zoom in to a region first.</p>
      )}
      {error && <Problem>{error}</Problem>}
      <ul className="areas">
        {areas.map((a) => (
          <li key={a.id}>
            <button type="button" className="text-button" onClick={() => fitBounds(a.bounds, 15)}>{a.name}</button>
            <span className="soft">{size(a.bytes)}, {dateWord(new Date(a.saved).toISOString())}</span>
            <button
              type="button" className="icon-button" aria-label={`Delete ${a.name}`}
              onClick={async () => {
                const rest = areas.filter((x) => x.id !== a.id)
                saved.set({ areas: rest })
                await removeArea(a.bounds, a.maxZoom, rest)
                toast(`${a.name} deleted from this device`)
              }}
            >
              <Trash2 size={18} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

type BackupFile = { app: 'vanlife'; saved: Saved; photos: Record<string, string> }

async function exportAll() {
  const state = saved.get()
  const photos: Record<string, string> = {}
  for (const p of state.journal.flatMap((e) => e.photos)) {
    const blob = await getPhoto(p.id)
    if (blob) photos[p.id] = await toDataUrl(blob)
  }
  // Map areas stay on the device: another one has to download its own.
  const file: BackupFile = { app: 'vanlife', saved: { ...state, areas: [] }, photos }
  saveFile(`vanlife-${today()}.json`, JSON.stringify(file), 'application/json')
}

async function importAll(file: File) {
  const data = await file.text().then((text) => JSON.parse(text) as Partial<BackupFile>).catch(() => null)
  if (data?.app !== 'vanlife' || !data.saved) throw new Error('This is not a file saved by this app.')
  for (const [id, url] of Object.entries(data.photos ?? {}))
    if (/^[a-z0-9]{4,12}$/.test(id) && url.startsWith('data:image/')) await putPhoto(id, await (await fetch(url)).blob())
  const { areas } = saved.get()
  saved.set({ ...repair(data.saved), areas })
}

function Backup() {
  const [busy, setBusy] = useState(false)
  return (
    <Section title="Move to another device, or keep a copy">
      <p>Your van, trips, saved places and journal exist only in this browser. Save them to a file now and then, and open that file on the other device.</p>
      <div className="actions">
        <button type="button" className="button quiet" disabled={busy} onClick={async () => { setBusy(true); await exportAll().catch((e) => toast(reason(e))); setBusy(false) }}><Download size={18} aria-hidden="true" /> Save to a file</button>
        <label className="button quiet file">
          <FolderInput size={18} aria-hidden="true" /> Open a file
          <input
            type="file" accept="application/json,.json"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file || !confirm('This replaces the van, trips, places and journal on this device. Continue?')) return
              await importAll(file).then(() => toast('Everything is back.'), (e) => toast(reason(e)))
            }}
          />
        </label>
      </div>
    </Section>
  )
}

function Places() {
  const places = useSaved((s) => s.places)
  if (!places.length) return null
  return (
    <Section title="Saved places" note={String(places.length)} open>
      <ul className="areas">
        {[...places].reverse().map((p) => (
          <li key={p.id}>
            <a href={/^[nwr]\d+$/.test(p.id) ? link.place(p.id, p) : link.point(p, p.name)}>{p.name}</a>
            <button type="button" className="icon-button" aria-label={`Remove ${p.name}`} onClick={() => saved.set((s) => ({ places: s.places.filter((x) => x.id !== p.id) }))}><Trash2 size={18} /></button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function About() {
  const { operatorName, operatorPlace, contactEmail, repository } = config()
  return (
    <article className="about">
      <BackRow to={link.more()}>About</BackRow>
      <h1>About Vanlife</h1>
      <p>A free tool for two questions: where can I sleep tonight, and how long can I stay? No account, no advertising, no tracking.</p>
      <h2>What leaves your device</h2>
      <p>The van, trips, places and journal stay in this browser. To work, the app asks these free services, and each of them sees your internet address and the question:</p>
      <ul>
        <li><a href="https://openfreemap.org">OpenFreeMap</a>: the piece of map you look at. The shading of the hills comes from Amazon's open data.</li>
        <li><a href="https://photon.komoot.io">Photon by komoot</a>: what you type into the search.</li>
        <li><a href="https://open-meteo.com">Open-Meteo</a>: the forecast, for a position rounded to about a kilometre.</li>
        <li><a href="https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/">Routing by FOSSGIS</a>: the stops of your trip and the size of the van.</li>
        <li><a href="https://pages.github.com">GitHub Pages</a>: delivers the app and the place data.</li>
      </ul>
      <h2>Where the data comes from</h2>
      <ul>
        <li>Places, services, height limits and maps: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License</a>. Collected with <a href="https://qlever.dev">QLever</a> and brought up to date every week. Something wrong? <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>.</li>
        <li>Map tiles: <a href="https://openfreemap.org">OpenFreeMap</a>, © <a href="https://openmaptiles.org">OpenMapTiles</a>. Hills: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen terrain tiles and their sources</a>.</li>
        <li>Weather: <a href="https://open-meteo.com">Open-Meteo</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</li>
        <li>Routes: <a href="https://github.com/valhalla/valhalla">Valhalla</a> on the server of FOSSGIS e.V.</li>
        <li>Borders: <a href="https://www.naturalearthdata.com">Natural Earth</a>. Letters: Barlow, SIL Open Font License. Icons: Lucide.</li>
      </ul>
      <h2>What it cannot promise</h2>
      <p>Volunteers write the data, and some of it is old, wrong or missing. Height limits above all: a bridge that is not on the map is not a bridge that is not there. The signs on the road decide, and you do.</p>
      <h2>Contact</h2>
      {contactEmail ? (
        <p>{[operatorName, operatorPlace].filter(Boolean).join(', ')}{operatorName || operatorPlace ? <br /> : null}<a href={`mailto:${contactEmail}`}>{contactEmail}</a></p>
      ) : (
        <p>This is a preview. Questions and mistakes: <a href={`${repository}/issues`}>write on GitHub</a>.</p>
      )}
      <p><a href={repository}>Source code</a></p>
    </article>
  )
}

export function MoreScreen() {
  const theme = useSaved((s) => s.theme)
  const hills = useSaved((s) => s.hills)
  const meta = useLoad('meta', loadMeta)
  return (
    <div className="more">
      <h1>More</h1>
      <Places />
      <Offline />
      <Install />
      <Section title="Look">
        <Choice label="Colours" value={theme} onChange={(t) => saved.set({ theme: t })} options={[['auto', 'Like the device'], ['day', 'Day'], ['night', 'Night']]} />
        <Switch label="Show hills on the map" hint="Loads more data" on={hills} onChange={(h) => saved.set({ hills: h })} />
      </Section>
      <Backup />
      <p className="note">
        {meta.data && <>{plural(meta.data.counts.stopover ?? 0, 'stopover')} and {plural(meta.data.counts.campsite ?? 0, 'campsite')} worldwide, OpenStreetMap data of {dateWord(meta.data.osm_date || meta.data.built)}. </>}
        <a href={link.more('about')}>About, sources and privacy</a>
      </p>
    </div>
  )
}
