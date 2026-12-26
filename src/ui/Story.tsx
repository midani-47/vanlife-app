/** Makes one web page out of chosen journal entries, to send to friends or to put on a website. */
import regular from '@fontsource/barlow/files/barlow-latin-400-normal.woff2?url'
import regularExtended from '@fontsource/barlow/files/barlow-latin-ext-400-normal.woff2?url'
import bold from '@fontsource/barlow-semi-condensed/files/barlow-semi-condensed-latin-600-normal.woff2?url'
import boldExtended from '@fontsource/barlow-semi-condensed/files/barlow-semi-condensed-latin-ext-600-normal.woff2?url'
import { Download, LoaderCircle, Send, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { dateWord, plural, size } from '../lib/format'
import { getPhoto, smaller, toDataUrl } from '../lib/photos'
import { saveFile } from '../lib/share'
import { dateSpan, fileName, journeys, storyPage, suggestTitle, type Picture } from '../lib/story'
import { link } from '../state/nav'
import { toast, useSaved, type Entry } from '../state/store'
import { BackRow, TitleField } from './bits'

const LETTERS = [
  ['Barlow', 400, regular, 'U+0-FF,U+131,U+152-153,U+2000-206F,U+20AC'],
  ['Barlow', 400, regularExtended, 'U+100-130,U+132-151,U+154-2AF,U+1E00-1EFF'],
  ['Barlow Semi Condensed', 600, bold, 'U+0-FF,U+131,U+152-153,U+2000-206F,U+20AC'],
  ['Barlow Semi Condensed', 600, boldExtended, 'U+100-130,U+132-151,U+154-2AF,U+1E00-1EFF'],
] as const

/** The letters travel inside the page, so that it looks the same everywhere. Without them it takes the letters of the device. */
async function letters(): Promise<string> {
  const rules = LETTERS.map(async ([family, weight, address, range]) => {
    const file = await (await fetch(address)).blob()
    return `@font-face{font-family:"${family}";font-weight:${weight};src:url(${await toDataUrl(new Blob([file], { type: 'font/woff2' }))}) format("woff2");unicode-range:${range}}`
  })
  return (await Promise.all(rules).catch(() => [])).join('')
}

async function makePage(title: string, entries: Entry[], tell: (done: number) => void): Promise<File> {
  const photos = new Map<string, Picture>()
  for (const p of entries.flatMap((e) => e.photos)) {
    const stored = await getPhoto(p.id)
    if (stored) {
      const { blob, width, height } = await smaller(stored, 1280)
      photos.set(p.id, { url: await toDataUrl(blob), width, height })
    }
    tell(photos.size)
  }
  const page = storyPage({ title, entries, photos, fonts: await letters(), home: location.origin + location.pathname })
  return new File([page], fileName(title), { type: 'text/html' })
}

/** Shows the finished page before anybody else sees it. */
function Preview({ file, title, onClose }: { file: File; title: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [address, setAddress] = useState('')
  useEffect(() => {
    box.current!.showModal()
    const made = URL.createObjectURL(file)
    setAddress(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  const canSend = navigator.canShare?.({ files: [file] }) ?? false
  return (
    <dialog ref={box} className="preview" aria-label="The finished page" onClose={onClose}>
      <div className="preview-bar">
        <button type="button" className="icon-button" onClick={() => box.current!.close()} aria-label="Close"><X size={22} /></button>
        <span className="soft">{size(file.size)}</span>
        <span className="spacer" />
        {canSend && <button type="button" className="button" onClick={() => void navigator.share({ files: [file], title }).catch(() => undefined)}><Send size={18} aria-hidden="true" /> Send</button>}
        <button type="button" className={canSend ? 'button quiet' : 'button'} onClick={() => saveFile(file.name, file)}><Download size={18} aria-hidden="true" /> Save</button>
      </div>
      {address && <iframe src={address} title={title} sandbox="allow-same-origin" />}
    </dialog>
  )
}

export function StoryScreen() {
  const journal = useSaved((s) => s.journal)
  const groups = useMemo(() => journeys(journal), [journal])
  // The last real journey is what one usually wants to show.
  const [chosen, setChosen] = useState(() => new Set((groups.find((g) => g.length > 1) ?? groups[0])?.map((e) => e.id)))
  const [ownTitle, setOwnTitle] = useState<string | null>(null)
  const [done, setDone] = useState<number | null>(null)
  const [file, setFile] = useState<File | null>(null)

  const entries = journal.filter((e) => chosen.has(e.id))
  const pictures = entries.reduce((n, e) => n + e.photos.length, 0)
  const title = ownTitle ?? suggestTitle(entries)
  const name = title.trim() || suggestTitle(entries)
  const choose = (list: Entry[], on: boolean) =>
    setChosen((now) => {
      const next = new Set(now)
      for (const e of list) on ? next.add(e.id) : next.delete(e.id)
      return next
    })
  const show = async () => {
    setDone(0)
    await makePage(name, entries, setDone).then(setFile, () => toast('The page could not be made. There may be too many photos in it.'))
    setDone(null)
  }

  return (
    <div className="story">
      <BackRow to={link.journal()}>Journal</BackRow>
      <h1>A page for friends</h1>
      <p>Your words and photos with a map of the route, in one file that opens in every browser. Nothing is uploaded: you look at it first, then you send it yourself or put it on your own website.</p>
      <TitleField label="Title of the page" hint="Title" max={120} value={title} onChange={setOwnTitle} />
      {groups.map((g) => {
        const all = g.every((e) => chosen.has(e.id))
        return (
          <fieldset key={g[0].id} className="journey">
            <legend>{dateSpan(g[0].date, g.at(-1)!.date)}</legend>
            {g.length > 1 && <button type="button" className="text-button" onClick={() => choose(g, !all)}>{all ? 'Leave out all' : 'Take all'}</button>}
            {g.map((e) => (
              <label key={e.id} className="check">
                <input type="checkbox" checked={chosen.has(e.id)} onChange={(x) => choose([e], x.target.checked)} />
                <span>
                  {e.title || e.place?.name || 'Without a title'}
                  <small>{[dateWord(e.date), e.title && e.place?.name, e.photos.length && plural(e.photos.length, 'photo')].filter(Boolean).join(', ')}</small>
                </span>
              </label>
            ))}
          </fieldset>
        )
      })}
      {/* It stays in place while it works, so that the keyboard finds it again after the preview. */}
      <button type="button" className="button wide-button story-end" disabled={!entries.length} aria-busy={done !== null} onClick={() => done === null && void show()}>
        {done === null ? `Look at the page${entries.length ? ` (${plural(entries.length, 'entry', 'entries')})` : ''}` : (
          <><LoaderCircle size={18} className="spin" aria-hidden="true" /> {pictures ? `Photo ${Math.min(done + 1, pictures)} of ${pictures}` : 'Making the page'}</>
        )}
      </button>
      <p className="note">Every place appears with the name it has in your journal. The map is rounded to about two kilometres, so the exact spot stays yours.</p>
      {file && <Preview file={file} title={name} onClose={() => setFile(null)} />}
    </div>
  )
}
