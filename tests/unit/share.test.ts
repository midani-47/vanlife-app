import { describe, expect, it } from 'vitest'
import { googleTrip, navigation, pack, toGpx, tripFromShare, tripToShare, unpack } from '../../src/lib/share'
import type { Stop, Trip } from '../../src/lib/trip'
import { link, parse } from '../../src/state/nav'

const stop = (name: string, x: Partial<Stop> = {}): Stop => ({ key: name, name, nights: 1, lat: 47.12345, lon: 13.54321, ...x })
const trip: Trip = {
  id: 'x', name: 'Über die Alpen', start: '2026-07-10', depart: '09:30', avoidTolls: true, avoidMotorways: false, maxHours: 5,
  stops: [stop('Wien', { nights: 0 }), stop('Zell am See', { nights: 2, spot: 'w123', water: true, dump: true }), stop('Lago d\u2019Iseo')],
}

describe('a trip inside a link', () => {
  it('comes out as it went in', async () => {
    const text = await pack(tripToShare(trip))
    expect(text).toMatch(/^[\w-]+$/)
    const back = tripFromShare(await unpack(text))!
    const plain = (t: Trip) => ({ ...t, id: '', stops: t.stops.map(({ key: _key, ...s }) => s) })
    expect(plain(back)).toEqual(plain(trip))
  })
  it('stays short enough for a message', async () => {
    const big = { ...trip, stops: Array.from({ length: 20 }, (_, i) => stop(`Stop number ${i}`, { lat: 40 + i * 0.777, lon: 5 + i * 0.333 })) }
    expect((await pack(tripToShare(big))).length).toBeLessThan(900)
  })
  it('refuses nonsense', async () => {
    for (const bad of [null, 1, 'x', [], {}, { v: 2, s: [] }, { v: 1 }, { v: 1, s: [1] }, { v: 1, s: [['a', 'b', 2]] }, { v: 1, s: [['a', NaN, 2]] }]) expect(tripFromShare(bad)).toBeNull()
    await expect(unpack('not a link')).rejects.toThrow()
    await expect(unpack('A'.repeat(70_000))).rejects.toThrow()
  })
  it('cuts what is out of range', () => {
    const t = tripFromShare({ v: 1, n: 'a'.repeat(500), d: '<b>', h: '99', m: 900, o: 77, s: [['', 95, -500, 1e9, 'javascript:1', 12]] })!
    expect(t.name).toHaveLength(80)
    expect(t).toMatchObject({ depart: '10:00', maxHours: 14 })
    expect(t.start).toMatch(/^\d{4}-\d\d-\d\d$/)
    expect(t.stops[0]).toMatchObject({ name: 'Stop', lat: 90, lon: -180, nights: 60, water: true, dump: true })
    expect(t.stops[0].spot).toBeUndefined()
  })
})

describe('going there', () => {
  it('writes links for navigation apps', () => {
    expect(navigation.google(trip.stops[0])).toBe('https://www.google.com/maps/dir/?api=1&destination=47.123450,13.543210&travelmode=driving')
    expect(navigation.other(trip.stops[0], 'A & B')).toBe('geo:47.123450,13.543210?q=47.123450,13.543210(A%20%26%20B)')
    expect(googleTrip(trip.stops)).toContain('waypoints=47.12345%2C13.54321')
    expect(googleTrip([trip.stops[0]])).toBeNull()
    expect(googleTrip(Array.from({ length: 12 }, () => trip.stops[0]))).toBeNull()
  })
  it('writes GPX that a strict reader accepts', () => {
    const gpx = toGpx('Tom & <Jerry>', [stop('A "quoted" name')], [[[13, 47], [14, 48]]])
    expect(gpx).toContain('<name>Tom &#38; &#60;Jerry&#62;</name>')
    expect(gpx).toContain('<trkpt lat="48.000000" lon="14.000000"/>')
    expect(gpx.match(/<trkseg>/g)).toHaveLength(1)
    expect(gpx).not.toMatch(/&(?!#\d+;)/)
  })
})

describe('addresses', () => {
  it('lead back to the same screen', () => {
    const p = { lat: 47.12345, lon: 13.54321 }
    expect(parse(link.place('w12', p))).toEqual({ at: 'place', id: 'w12', ...p })
    expect(parse(link.point(p, 'Café / Bar 50 %'))).toEqual({ at: 'point', ...p, name: 'Café / Bar 50 %' })
    expect(parse(link.rules('at'))).toEqual({ at: 'rules', cc: 'AT' })
    expect(parse(link.van())).toEqual({ at: 'van', part: '' })
    expect(parse(link.map)).toEqual({ at: 'map' })
  })
  it('go to the map when they are broken', () => {
    for (const bad of ['', '#', '#/nothing', '#/place/x1/1,2', '#/place/w1/99,2', '#/point/a,b', '#/place/w1']) expect(parse(bad)).toEqual({ at: 'map' })
    expect(parse('#/point/1,2/%E0%A4%A')).toMatchObject({ at: 'point', name: '' })
  })
})
