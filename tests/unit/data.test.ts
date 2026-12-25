import { describe, expect, it } from 'vitest'
import { planArea } from '../../src/lib/offline'
import { parseCoordinates } from '../../src/lib/search'
import source from '../../pipeline/build_spots.py?raw'
import { decodeLimit, decodeService, decodeSleep, fact, osmUrl, serviceFact, SERVICE_BITS, SLEEP_BITS } from '../../src/lib/spots'

describe('the files of the data pipeline', () => {
  it('are read with the same list of facts they are written with', () => {
    const list = (name: string) => [...source.match(new RegExp(`^${name} = [\\[(]([^\\])]+)`, 'm'))![1].matchAll(/'(\w+)'/g)].map((m) => m[1])
    expect(list('SLEEP_BITS')).toEqual([...SLEEP_BITS])
    expect(list('SERVICE_BITS')).toEqual([...SERVICE_BITS])
  })
  it('turn into places', () => {
    const s = decodeSleep([0, 'w12', 4712345, 1354321, 0b101, 0b10, 'Stellplatz', { h: 'Apr-Oct', H: 3.2, t: 202403 }])
    expect(s).toMatchObject({ kind: 'stopover', id: 'w12', lat: 47.12345, lon: 13.54321, name: 'Stellplatz', hours: 'Apr-Oct', maxHeight: 3.2, edited: 202403 })
    expect([fact(s, 'fee'), fact(s, 'power'), fact(s, 'water'), fact(s, 'dump')]).toEqual([true, false, true, null])
    expect(decodeSleep([4, 'n1', 0, 0, 0, 0, 0, 0])).toMatchObject({ kind: 'services', name: '' })
    const w = decodeService([10, 'n5', 4700000, 1300000, 0b10, 0, 0])
    expect(w).toMatchObject({ kind: 'water', name: '' })
    expect(serviceFact(w, 'drinkable')).toBe(true)
    expect(decodeLimit([280, 4700000, 1300000, 4700010, 1300020, 2, 'w9'])).toEqual({ height: 280, kind: 'bar', id: 'w9', a: { lat: 47, lon: 13 }, b: { lat: 47.0001, lon: 13.0002 } })
  })
  it('link to the original', () => {
    expect(osmUrl('w12')).toBe('https://www.openstreetmap.org/way/12')
  })
})

describe('saving an area', () => {
  const box = (km: number) => ({ w: 13, e: 13 + km / 76, s: 47, n: 47 + km / 111 })
  it('takes every street of a valley and less detail of a country', () => {
    expect(planArea(box(40))!.maxZoom).toBe(14)
    const large = planArea(box(400))!
    expect(large.maxZoom).toBeLessThan(13)
    expect(large.maxZoom).toBeGreaterThan(8)
  })
  it('stays below the limit of the map server', () => {
    for (const km of [1, 10, 50, 100, 200, 400, 800]) expect(planArea(box(km))?.tiles ?? 0).toBeLessThanOrEqual(2500)
    expect(planArea({ w: -170, e: 170, s: -80, n: 80 })).toBeNull()
  })
})

describe('typed coordinates', () => {
  it.each([['48.21, 16.37', 48.21, 16.37], ['48.21 16.37', 48.21, 16.37], ['-33.9,18.4', -33.9, 18.4]])('%s', (text, lat, lon) => {
    expect(parseCoordinates(text)).toEqual({ lat, lon })
  })
  it.each(['Wien', '48', '99, 200', '1010 Wien', ''])('"%s" is not a coordinate', (text) => expect(parseCoordinates(text)).toBeNull())
})
