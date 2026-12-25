import { afterEach, describe, expect, it, vi } from 'vitest'
import { NoRoad, legKey, routeAll, type Leg } from '../../src/lib/route'
import { searchPlaces, tidy, village, type PhotonFeature } from '../../src/lib/search'
import { vanFrom } from '../../src/lib/van'

const found = (name: string, osm_key: string, type: string, lon: number, lat: number, state = 'Upper Austria'): PhotonFeature =>
  ({ geometry: { coordinates: [lon, lat] }, properties: { name, osm_key, type, state, country: 'Austria' } })

const AREA = found('Hallstatt', 'boundary', 'city', 13.5989, 47.5348) // the middle is a glacier
const VILLAGE = found('Hallstatt', 'place', 'district', 13.6487, 47.5622)

afterEach(() => vi.unstubAllGlobals())

describe('the list of found places', () => {
  it('shows the village instead of the middle of its area, and only once', () => {
    const list = tidy([AREA, VILLAGE])
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ lat: 47.5622, lon: 13.6487 })
    expect(list[0].area).toBeUndefined()
  })
  it('does not take a village of the same name far away', () => {
    const list = tidy([AREA, found('Hallstatt', 'place', 'village', 9, 48, 'Elsewhere')])
    expect(list).toHaveLength(2)
    expect(list[0].area).toBe(true)
  })
  it('drops lines that read the same and keeps six', () => {
    const stops = Array.from({ length: 9 }, () => found('Zermatt', 'railway', 'house', 7.7, 46))
    expect(tidy(stops)).toHaveLength(1)
    expect(tidy('abcdefghi'.split('').map((n) => found(n, 'place', 'city', 7, 46)))).toHaveLength(6)
  })
  it('leaves states and countries alone', () => {
    expect(tidy([found('Tyrol', 'boundary', 'state', 11.5, 47.2)])[0].area).toBeUndefined()
  })
})

describe('where the search looks', () => {
  const never = new AbortController().signal
  const asked = (answers: PhotonFeature[][]) => {
    const ask = vi.fn(async (_url: string) => Response.json({ features: answers.shift() ?? [] }))
    vi.stubGlobal('fetch', ask)
    return ask
  }
  it('looks in and around Europe first', async () => {
    const ask = asked([[VILLAGE]])
    expect(await searchPlaces('Hallstatt', { lat: 48, lon: 16 }, never)).toHaveLength(1)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][0]).toContain('bbox=')
  })
  it('looks everywhere if there is nothing, or if the map is elsewhere', async () => {
    const ask = asked([[], [found('Denver', 'place', 'city', -105, 39.7)]])
    expect((await searchPlaces('Denver', { lat: 48, lon: 16 }, never))[0].name).toBe('Denver')
    expect(ask).toHaveBeenCalledTimes(2)
    const far = asked([[found('Denver', 'place', 'city', -105, 39.7)]])
    await searchPlaces('Denver', { lat: 40, lon: -100 }, never)
    expect(far).toHaveBeenCalledTimes(1)
    expect(far.mock.calls[0][0]).not.toContain('bbox=')
  })
})

describe('looking up the village of an area', () => {
  const area = tidy([AREA])[0]
  it('moves the point to the village', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ features: [VILLAGE] })))
    expect(await village(area)).toMatchObject({ name: 'Hallstatt', lat: 47.5622, area: false })
  })
  it('keeps the point if the service fails or knows nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ features: [] })))
    expect(await village(area)).toBe(area)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    expect(await village(area)).toBe(area)
  })
  it('asks nothing for an ordinary place', async () => {
    const ask = vi.fn()
    vi.stubGlobal('fetch', ask)
    await village(tidy([VILLAGE])[0])
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('routes through many stops', () => {
  const van = vanFrom('l3h2')
  const free = { avoidTolls: false, avoidMotorways: false }
  const points = Array.from({ length: 9 }, (_, i) => ({ lat: 47, lon: 10 + i }))
  /** A service that refuses the whole question as soon as one leg of it starts at a bad point. */
  const service = (bad: number[]) => vi.fn(async (list: typeof points): Promise<Leg[]> => {
    if (list.slice(0, -1).some((p) => bad.includes(p.lon - 10))) throw new NoRoad('No road')
    return list.slice(1).map((p, i) => ({ key: legKey(list[i], p, van, free), km: 1, hours: 1, line: [], toll: false, ferry: false }))
  })
  it('asks once if everything is fine', async () => {
    const ask = service([])
    expect((await routeAll(points, van, free, undefined, ask)).legs).toHaveLength(8)
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('finds the one leg without a road and keeps the others in order', async () => {
    const ask = service([5])
    const { legs, blocked } = await routeAll(points, van, free, undefined, ask)
    expect(blocked).toEqual({ [legKey(points[5], points[6], van, free)]: 'No road' })
    expect(legs.map((l) => l.key)).toEqual([0, 1, 2, 3, 4, 6, 7].map((i) => legKey(points[i], points[i + 1], van, free)))
    expect(ask.mock.calls.length).toBeLessThanOrEqual(7)
  })
  it('passes on every other problem', async () => {
    const ask = vi.fn(async () => { throw new Error('busy') })
    await expect(routeAll(points, van, free, undefined, ask)).rejects.toThrow('busy')
    expect(ask).toHaveBeenCalledTimes(1)
  })
})
