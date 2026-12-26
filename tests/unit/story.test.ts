import { describe, expect, it } from 'vitest'
import { dateSpan, fileName, journeys, stopsOf, storyMap, storyPage, suggestTitle } from '../../src/lib/story'
import type { Entry } from '../../src/state/store'

const entry = (date: string, x: Partial<Entry> = {}): Entry => ({ id: date, date, title: '', text: '', slept: true, photos: [], ...x })
const bled = { lat: 46.36312, lon: 14.08217, name: 'Bled', cc: 'SI' }
const piran = { lat: 45.52861, lon: 13.56914, name: 'Piran', cc: 'SI' }
const rovinj = { lat: 45.08139, lon: 13.63886, name: 'Rovinj', cc: 'HR' }
/** As in the app: the newest first. */
const autumn = [entry('2026-10-08', { place: bled }), entry('2026-10-07', { place: rovinj }), entry('2026-10-05', { place: piran }), entry('2026-10-02', { place: bled })]
const page = (entries: Entry[], title = 'A title') => storyPage({ title, entries, photos: new Map(), fonts: '', home: 'https://example.org/van/' })

describe('journeys in a journal', () => {
  it('end after five days without an entry', () => {
    const list = [entry('2026-11-20'), ...autumn, entry('2026-06-14'), entry('2026-06-13')]
    expect(journeys(list).map((j) => j.map((e) => e.date))).toEqual([
      ['2026-11-20'], ['2026-10-02', '2026-10-05', '2026-10-07', '2026-10-08'], ['2026-06-13', '2026-06-14'],
    ])
    expect(journeys([entry('2026-10-11'), entry('2026-10-06')])).toHaveLength(2)
    expect(journeys([])).toEqual([])
  })
  it('keep the order of one day', () => {
    const [day] = journeys([entry('2026-10-02', { id: 'evening' }), entry('2026-10-02', { id: 'morning' })])
    expect(day.map((e) => e.id)).toEqual(['morning', 'evening'])
  })
})

describe('words about a journey', () => {
  it('say only what is needed of the first date', () => {
    expect(dateSpan('2026-10-02', '2026-10-02')).toBe('2 October 2026')
    expect(dateSpan('2026-10-02', '2026-10-08')).toBe('2 to 8 October 2026')
    expect(dateSpan('2026-09-28', '2026-10-03')).toBe('28 September to 3 October 2026')
    expect(dateSpan('2026-12-30', '2027-01-02')).toBe('30 December 2026 to 2 January 2027')
  })
  it('suggest a title', () => {
    expect(suggestTitle(autumn)).toBe('Slovenia and Croatia, October 2026')
    expect(suggestTitle([entry('2026-10-02'), entry('2026-11-02')])).toBe('Van journal, October to November 2026')
    expect(suggestTitle(['AT', 'IT', 'FR', 'MA'].map((cc, i) => entry(`2026-0${i + 1}-01`, { place: { ...bled, cc } })))).toBe('4 countries, January to April 2026')
    expect(suggestTitle([entry('2026-01-01', { place: { ...bled, cc: 'MA' } })])).toBe('Morocco, January 2026')
    expect(suggestTitle([])).toBe('')
  })
  it('make a file name that every device accepts', () => {
    expect(fileName('Slovenia & Croatia, October 2026')).toBe('slovenia-croatia-october-2026.html')
    expect(fileName('Über den Vršič!')).toBe('uber-den-vrsic.html')
    expect(fileName('../../ü')).toBe('u.html')
    expect(fileName('東京')).toBe('van-journal.html')
  })
})

describe('the map of a journey', () => {
  const visits = [...stopsOf(autumn).values()]
  it('numbers the places in the order of the visit and knows one that comes again', () => {
    expect([...stopsOf(autumn)].map(([id, s]) => [id, s.number, s.name])).toEqual([
      ['2026-10-02', 1, 'Bled'], ['2026-10-05', 2, 'Piran'], ['2026-10-07', 3, 'Rovinj'], ['2026-10-08', 1, 'Bled'],
    ])
  })
  it('has a pin and a name for each place, inside the picture', () => {
    const drawing = storyMap(visits, 390, 330)
    const pins = [...drawing.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="(\d+)"/g)].map((m) => m.slice(1).map(Number))
    expect(pins).toHaveLength(3)
    for (const [x, y, w] of pins) expect(x > 0 && y > 0 && x + w < 390 && y + 24 < 330).toBe(true)
    for (const name of ['Bled', 'Piran', 'Rovinj', 'Slovenia', 'Croatia', 'Italy']) expect(drawing).toContain(`>${name}</text>`)
    expect(drawing.match(/class="seen"/g)).toHaveLength(2)
  })
  it('puts places that would cover each other on one pin', () => {
    const near = stopsOf([entry('2026-08-03', { place: { ...bled, lat: 38, lon: 23 } }), entry('2026-08-02', { place: { ...bled, lat: 46.4 } }), entry('2026-08-01', { place: bled })])
    expect(storyMap([...near.values()], 390, 330)).toContain('>1-2</text>')
  })
  it('is left out where the app knows no borders', () => {
    expect(storyMap([...stopsOf([entry('2026-08-01', { place: { lat: 38.6, lon: -109.5, name: 'Moab', cc: null } })]).values()], 390, 330)).toBe('')
    expect(storyMap([], 390, 330)).toBe('')
  })
})

describe('the page for friends', () => {
  it('never contains the exact spot', () => {
    const text = page(autumn)
    for (const p of [bled, piran, rovinj]) for (const x of [p.lat, p.lon]) expect(text).not.toContain(x.toFixed(3))
    // Every other spot in the same square of about two kilometres gives the same page.
    const elsewhere = (x: number) => Math.round(x / 0.02) * 0.02 + 0.007
    const moved = autumn.map((e) => ({ ...e, place: { ...e.place!, lat: elsewhere(e.place!.lat), lon: elsewhere(e.place!.lon) } }))
    expect(page(moved)).toBe(text)
  })
  it('shows words as words, whatever is in them', () => {
    const bad = '<img src=x onerror=alert(1)>'
    const text = page([entry('2026-10-02', { title: bad, text: `${bad}\nsecond line\n\nsecond part & "more"`, place: { ...bled, name: bad } })], bad)
    expect(text).not.toContain('<img')
    expect(text).toContain('onerror=alert(1)&#62;<br>second line</p><p>second part &#38; &#34;more&#34;</p>')
  })
  it('needs nothing from outside', () => {
    const photo = { id: 'p1', width: 1200, height: 800 }
    const text = storyPage({
      title: 'x', entries: [entry('2026-10-02', { place: bled, photos: [photo, { ...photo, id: 'lost' }] })],
      photos: new Map([['p1', { url: 'data:image/jpeg;base64,AAAA', width: 1200, height: 800 }]]), fonts: '', home: 'https://example.org/van/',
    })
    expect(text.match(/<img /g)).toHaveLength(1)
    expect(text.match(/https?:[^"]+/g)).toEqual(['https://example.org/van/'])
    expect(text).not.toMatch(/<script|@import|url\(/)
  })
  it('counts nights and names countries only if the title does not', () => {
    expect(page(autumn)).toContain('<span>2 to 8 October 2026</span> <span>4 nights in the van</span> <span>Slovenia, Croatia</span>')
    expect(page(autumn, suggestTitle(autumn))).not.toContain('Slovenia, Croatia')
    expect(page([entry('2026-10-02', { slept: false })])).not.toContain('night')
  })
})
