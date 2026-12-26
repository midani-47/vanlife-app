import { describe, expect, it } from 'vitest'
import { LineIndex, type Line } from '../../src/lib/geo'
import type { Leg } from '../../src/lib/route'
import type { Limit, Service, Spot } from '../../src/lib/spots'
import { breakLeg, bridgesOn, tankStops, timeline, totals, type LegInfo, type OnRoute, type Stop, type Trip } from '../../src/lib/trip'
import { FULL, vanFrom } from '../../src/lib/van'

const van = vanFrom('l3h2')
const stop = (name: string, nights: number, x: Partial<Stop> = {}): Stop => ({ key: name, name, nights, lat: 47, lon: 13, ...x })
const leg = (km: number, hours: number): Leg => ({ key: '', km, hours, line: [[13, 47], [14, 47]], toll: false, ferry: false })
const trip = (...stops: Stop[]): Trip => ({ id: 't', name: 'Test', start: '2026-07-10', depart: '10:00', stops, avoidTolls: false, avoidMotorways: false, maxHours: 4 })
/** A moment in July on the clock of Austria, where the stops are. */
const at = (day: number, hour: number, minute = 0) => Date.UTC(2026, 6, day, hour - 2, minute)

describe('timeline', () => {
  it('adds breaks to the drive and nights to the date', () => {
    const t = timeline(trip(stop('Home', 0), stop('Lake', 2), stop('Sea', 1)), [leg(300, 4), leg(200, 2)])
    expect(t[0].leave).toBe(at(10, 10))
    expect(t[1].arrive).toBe(at(10, 14, 30)) // 4 hours and half an hour of breaks
    expect(t[1].leave).toBe(at(12, 10))
    expect(t[2].arrive).toBe(at(12, 12, 15))
  })
  it('goes on after an hour where nobody sleeps', () => {
    const t = timeline(trip(stop('Home', 0), stop('Lunch', 0), stop('Sea', 1)), [leg(100, 2), leg(100, 2)])
    expect(t[1].leave! - t[1].arrive!).toBe(3_600_000)
  })
  it('starts later if the first stop has nights', () => {
    expect(timeline(trip(stop('Home', 2), stop('Sea', 1)), [leg(100, 2)])[0].leave).toBe(at(12, 10))
  })
  it('notices an arrival in the dark', () => {
    const t = timeline({ ...trip(stop('Home', 0), stop('Lake', 1)), depart: '17:00' }, [leg(500, 6)])
    expect(t[1].afterDark).toBe(true)
    expect(timeline(trip(stop('Home', 0), stop('Lake', 1)), [leg(100, 2)])[1].afterDark).toBe(false)
  })
  it('knows that it is still dark after midnight, and that this night counts', () => {
    const [, t] = timeline({ ...trip(stop('Home', 0), stop('Lake', 1)), depart: '18:00' }, [leg(700, 7)])
    expect(t.arrive).toBe(at(11, 1, 52) + 30_000) // seven hours of driving and the breaks
    expect(t.afterDark).toBe(true)
    expect(t.sunset! < t.arrive! && t.sunset! > at(10, 20)).toBe(true)
    expect(t.leave).toBe(at(11, 18))
  })
  it('uses the clock of the place, not the one of this computer', () => {
    const athens = stop('Athens', 1, { lat: 37.98, lon: 23.73 })
    const [home, there, back] = timeline(trip(stop('Home', 0), athens, stop('Home', 0)), [leg(1700, 8), leg(1700, 8)])
    expect(home).toMatchObject({ leave: at(10, 10), shift: 0 })
    expect(there).toMatchObject({ arrive: at(10, 19), leave: at(11, 9), shift: 1, zone: 'Europe/Athens' }) // ten o'clock in Greece
    expect(back.shift).toBe(-1)
  })
  it('does not talk about sunset where the sun stays away', () => {
    const north = [stop('Home', 0, { lat: 69.6, lon: 18.9 }), stop('Fjord', 1, { lat: 69.6, lon: 19.5 })]
    expect(timeline({ ...trip(...north), start: '2026-12-20', depart: '18:00' }, [leg(50, 1)])[1]).toMatchObject({ sunset: null, afterDark: true })
    expect(timeline({ ...trip(...north), start: '2026-06-20', depart: '22:00' }, [leg(50, 1)])[1]).toMatchObject({ sunset: null, afterDark: false })
  })
  it('stays honest when a route or the date is missing', () => {
    const t = timeline(trip(stop('Home', 0), stop('Lake', 1), stop('Sea', 1)), [undefined, leg(100, 1)])
    expect(t.map((m) => m.arrive)).toEqual([null, null, null])
    expect(timeline({ ...trip(stop('Home', 0)), start: '' }, [])[0].leave).toBeNull()
  })
  it('survives the change to winter time', () => {
    const t = timeline({ ...trip(stop('Home', 0), stop('Lake', 2), stop('Sea', 1)), start: '2026-10-24' }, [leg(100, 2), leg(100, 2)])
    expect(new Date(t[1].leave!).toISOString()).toBe('2026-10-26T09:00:00.000Z') // ten o'clock, now one hour ahead of UTC instead of two
  })
})

it('adds up kilometres, nights and fuel', () => {
  const t = totals(trip(stop('A', 0), stop('B', 2), stop('C', 3)), [leg(300, 4), leg(100, 1)], van)
  expect(t).toMatchObject({ km: 400, hours: 5, nights: 5, fuel: 38 })
  expect(t.cost).toBeCloseTo(62.7)
})

describe('low bridges', () => {
  // The route runs 10 km to the east along latitude 47.
  const line: Line = [[13, 47], [13.05, 47], [13.1318, 47]]
  const index = new LineIndex(line)
  const limit = (height: number, a: [number, number], b: [number, number], id = 'w1'): Limit => ({ id, height, kind: 'road', a: { lon: a[0], lat: a[1] }, b: { lon: b[0], lat: b[1] } })
  it('counts when the road under it is part of the route', () => {
    const [b] = bridgesOn(index, [limit(250, [13.06, 47], [13.0605, 47])], van)
    expect(b).toMatchObject({ low: true, height: 250 })
    expect(b.atKm).toBeCloseTo(4.55, 1)
  })
  it('does not count when a low road only crosses the route', () => {
    expect(bridgesOn(index, [limit(250, [13.06, 46.9998], [13.06, 47.0002])], van)).toEqual([])
    expect(bridgesOn(index, [limit(250, [13.06, 46.9999], [13.06, 47.0001])], van)).toEqual([])
  })
  it('does not count on a parallel road', () => {
    expect(bridgesOn(index, [limit(250, [13.06, 47.0005], [13.0605, 47.0005])], van)).toEqual([])
  })
  it('counts height bars, which are single points', () => {
    expect(bridgesOn(index, [{ ...limit(210, [13.07, 47], [13.07, 47]), kind: 'bar' }], van)).toHaveLength(1)
  })
  it('tells tight from too low, and ignores high ones', () => {
    const list = bridgesOn(index, [limit(290, [13.02, 47], [13.0205, 47], 'a'), limit(250, [13.06, 47], [13.0605, 47], 'b'), limit(450, [13.08, 47], [13.0805, 47], 'c')], van)
    expect(list.map((b) => [b.id, b.low])).toEqual([['a', false], ['b', true]])
  })
  it('names a bridge in pieces only once', () => {
    expect(bridgesOn(index, [limit(250, [13.06, 47], [13.0605, 47], 'a'), limit(250, [13.0605, 47], [13.061, 47], 'b')], van)).toHaveLength(1)
  })
})

const spot = (id: string, atKm: number, x: Partial<OnRoute<Spot>> = {}): OnRoute<Spot> => ({ id, kind: 'stopover', name: id, lat: 47, lon: 13, yes: 0, no: 0, atKm, offKm: 1, ...x })
const service = (id: string, atKm: number, kind: Service['kind'] = 'dump', offKm = 0.5): OnRoute<Service> => ({ id, kind, name: '', lat: 47, lon: 13, yes: 0, no: 0, atKm, offKm })
const info = (x: Partial<LegInfo> = {}): LegInfo => ({ bridges: [], services: [], sleep: [], ...x })

describe('breaking a long drive', () => {
  const long = leg(800, 8) // four hours are 400 km
  it('only speaks up when the drive is too long', () => {
    expect(breakLeg(leg(200, 2), info({ sleep: [spot('a', 100)] }), 4)).toEqual([])
  })
  it('offers places in the second half of the first day', () => {
    const names = breakLeg(long, info({ sleep: [spot('early', 100), spot('good', 330), spot('late', 500)] }), 4).map((s) => s.id)
    expect(names).toEqual(['good'])
  })
  it('prefers stopovers close to the road', () => {
    const list = [spot('camp', 330, { kind: 'campsite' }), spot('far', 330, { offKm: 7 }), spot('best', 330)]
    expect(breakLeg(long, info({ sleep: list }), 4)[0].id).toBe('best')
  })
})

describe('emptying and filling', () => {
  const legs = [leg(100, 1.5), leg(100, 1.5), leg(100, 1.5)]
  it('says nothing on a short trip', () => {
    expect(tankStops(trip(stop('A', 0), stop('B', 2)), [info()], legs, van, FULL)).toEqual([])
  })
  it('finds a dump station before the toilet is full', () => {
    const t = trip(stop('A', 0), stop('B', 3), stop('C', 2), stop('D', 0))
    const list = tankStops(t, [info(), info({ services: [service('n1', 40), service('n2', 90)] }), info()], legs, van, FULL)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ leg: 1, place: { id: 'n2' } })
    expect(list[0].why).toContain('toilet')
  })
  it('knows that a stop with its own dump point solves it', () => {
    const t = trip(stop('A', 0), stop('B', 3, { water: true, dump: true }), stop('C', 2), stop('D', 0))
    expect(tankStops(t, [info(), info(), info()], legs, van, FULL)).toEqual([])
  })
  it('says so when there is no place along the way', () => {
    const [x] = tankStops(trip(stop('A', 0), stop('B', 3), stop('C', 3)), [info(), info()], legs, van, FULL)
    expect(x.place).toBeNull()
  })
})
