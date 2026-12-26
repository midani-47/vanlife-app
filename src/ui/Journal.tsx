/** The travel journal: nights, words and photos. It stays on this device until you export it. */
import { ImagePlus, MapPin, Moon, Plus, Send, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { countryAt, countryName } from '../lib/countries'
import { dateWord, plural } from '../lib/format'
import type { LatLon } from '../lib/geo'
import { addPhoto, removePhoto, usePhoto } from '../lib/photos'
import { townOf, type Place } from '../lib/search'
import { newId, today } from '../lib/share'
import { flyTo } from '../map/map'
import { go, link } from '../state/nav'
import { live, saved, toast, useSaved, type Entry, type Photo } from '../state/store'
import { BackRow, Switch, TitleField, Waiting } from './bits'
import { locate, PlaceSearch } from './Search'
import { TownSign } from './signs'
import { StoryScreen } from './Story'

const change = (id: string, c: Partial<Entry>) => saved.set((s) => ({ journal: s.journal.map((e) => (e.id === id ? { ...e, ...c } : e)) }))
const byDate = (a: Entry, b: Entry) => b.date.localeCompare(a.date)

function Picture({ photo, onRemove, big = false }: { photo: Photo; onRemove?: () => void; big?: boolean }) {
  const url = usePhoto(photo.id)
  return (
    <figure className={big ? 'photo big' : 'photo'} style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
      {url && <img src={url} alt="" />}
      {onRemove && <button type="button" onClick={onRemove} aria-label="Remove this photo"><X size={18} /></button>}
    </figure>
  )
}

async function setPlace(id: string, p: LatLon, name?: string) {
  const known = name ?? (await townOf(p).catch(() => null)) ?? 'Point on the map'
  change(id, { place: { lat: p.lat, lon: p.lon, name: known, cc: countryAt(p) } })
}

function EntryPage({ entry: e }: { entry: Entry }) {
  const [busy, setBusy] = useState(false)
  const [searching, setSearching] = useState(false)
  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    for (const file of [...files].slice(0, 20)) {
      try {
        const { photo, facts } = await addPhoto(file)
        const now = saved.get().journal.find((x) => x.id === e.id)
        if (!now) break
        change(e.id, { photos: [...now.photos, photo] })
        // The first photo with a place or a date fills what is still empty.
        if (facts.place && !now.place) await setPlace(e.id, facts.place)
        if (facts.taken && !now.photos.length && now.date === today()) change(e.id, { date: facts.taken.slice(0, 10) })
      } catch (error) {
        toast((error as Error).message)
      }
    }
    setBusy(false)
  }
  const remove = () => {
    saved.set((s) => ({ journal: s.journal.filter((x) => x.id !== e.id) }))
    go(link.journal())
    let undone = false
    toast('Entry deleted', { label: 'Undo', run: () => { undone = true; saved.set((s) => ({ journal: [...s.journal, e] })) } })
    setTimeout(() => { if (!undone) e.photos.forEach((p) => void removePhoto(p.id)) }, 9000)
  }
  return (
    <article className="entry">
      <BackRow to={link.journal()}>
        <span>Saved on this device</span>
        <span className="spacer" />
        <button type="button" className="icon-button" onClick={remove} aria-label="Delete this entry"><Trash2 size={20} /></button>
      </BackRow>
      <h1 className="hidden">Journal entry</h1>
      <TitleField label="Title" hint="Title" max={120} value={e.title} onChange={(title) => change(e.id, { title })} />
      <div className="trip-dates">
        <label>Date<input type="date" value={e.date} onChange={(x) => x.target.value && change(e.id, { date: x.target.value })} /></label>
      </div>
      {searching ? (
        <PlaceSearch label="Where was that?" onClose={() => setSearching(false)} onPick={(p: Place) => { void setPlace(e.id, p, p.name); setSearching(false) }} />
      ) : e.place ? (
        <div className="entry-place">
          <a href={link.point(e.place, e.place.name)}><TownSign>{e.place.name}</TownSign></a>
          <button type="button" className="text-button" onClick={() => setSearching(true)}>Change</button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="button quiet" onClick={() => locate((p) => void setPlace(e.id, p))}><MapPin size={18} aria-hidden="true" /> I am here now</button>
          <button type="button" className="button quiet" onClick={() => setSearching(true)}>Search the place</button>
        </div>
      )}
      <Switch label="Slept here in the van" on={e.slept} onChange={(slept) => change(e.id, { slept })} />
      <textarea value={e.text} rows={7} placeholder="What do you want to remember?" aria-label="Text" onChange={(x) => change(e.id, { text: x.target.value })} />
      <div className="photos">
        {e.photos.map((p) => (
          <Picture key={p.id} photo={p} big onRemove={() => { change(e.id, { photos: e.photos.filter((x) => x.id !== p.id) }); void removePhoto(p.id) }} />
        ))}
      </div>
      {busy && <Waiting>Making the photos smaller</Waiting>}
      <label className="button quiet file">
        <ImagePlus size={19} aria-hidden="true" /> Add photos
        <input type="file" accept="image/*" multiple onChange={(x) => { void add(x.target.files); x.target.value = '' }} />
      </label>
      <p className="note">The place and time are read from the photo on this device. Nothing is uploaded.</p>
    </article>
  )
}

export function JournalScreen({ id }: { id: string }) {
  const journal = useSaved((s) => s.journal)
  const list = useMemo(() => [...journal].sort(byDate), [journal])
  if (id === 'story') return <StoryScreen />
  const open = list.find((e) => e.id === id)
  if (open) return <EntryPage key={open.id} entry={open} />
  const create = () => {
    const e: Entry = { id: newId(), date: today(), title: '', text: '', slept: true, photos: [] }
    saved.set((s) => ({ journal: [e, ...s.journal] }))
    go(link.journal(e.id))
  }
  const nights = list.filter((e) => e.slept)
  const lands = new Set(list.map((e) => e.place?.cc?.slice(0, 2)).filter(Boolean))
  return (
    <div className="journal">
      <h1>Journal</h1>
      {list.length === 0 ? (
        <p>Write down where you slept, with photos. If a photo knows where it was taken, the place fills itself in. Everything stays on this device until you export it.</p>
      ) : (
        <dl className="facts-row">
          <div><dt>Nights in the van</dt><dd>{nights.length}</dd></div>
          <div><dt>Countries</dt><dd>{lands.size}</dd></div>
          <div><dt>Photos</dt><dd>{list.reduce((n, e) => n + e.photos.length, 0)}</dd></div>
        </dl>
      )}
      <button type="button" className="button wide-button" onClick={create}><Plus size={20} aria-hidden="true" /> New entry</button>
      {list.length > 0 && <a className="button quiet wide-button" href={link.journal('story')}><Send size={18} aria-hidden="true" /> Make a page for friends</a>}
      <ul className="entries">
        {list.map((e) => (
          <li key={e.id}>
            <a href={link.journal(e.id)}>
              {e.photos[0] && <Picture photo={e.photos[0]} />}
              <span className="soft">{dateWord(e.date)}{e.place ? `, ${e.place.name}` : ''}{e.place?.cc ? `, ${countryName(e.place.cc)}` : ''}</span>
              <strong>{e.slept && <Moon size={17} aria-label="Slept here" />} {e.title || 'Without a title'}</strong>
              {e.text && <span>{e.text.length > 160 ? e.text.slice(0, 159) + '\u2026' : e.text}</span>}
              {e.photos.length > 1 && <span className="soft">{plural(e.photos.length, 'photo')}</span>}
            </a>
            {e.place && <button type="button" className="text-button" onClick={() => { live.set({ sheet: 'low' }); go(link.point(e.place!, e.place!.name)); flyTo(e.place!, 12) }}>On the map</button>}
          </li>
        ))}
      </ul>
    </div>
  )
}
