import { describe, expect, it } from 'vitest'
import { clock, dateWord, day, days, degrees, duration, km, monthWord, partOfDay, plural, reason, size } from '../../src/lib/format'
import { niceTicks } from '../../src/ui/charts'
import { repair } from '../../src/state/store'

const NOW = Date.UTC(2026, 11, 25, 12) // Friday noon
const HOUR = 3_600_000

describe('words for numbers', () => {
  it('distances', () => expect([0.02, 0.34, 1.234, 12.6, 1234].map(km)).toEqual(['50\u00a0m', '350\u00a0m', '1.2\u00a0km', '13\u00a0km', '1,234\u00a0km']))
  it('durations', () => expect([0.5, 1, 2.26, 2.99, 11.5].map(duration)).toEqual(['30 min', '1 h', '2 h 15 min', '3 h', '11 h 30 min']))
  it('days', () => expect([20, 48, 80, 300].map(days)).toEqual(['20 hours', '2 days', '3.3 days', '13 days']))
  it('degrees with a real minus', () => expect(degrees(-3.4)).toBe('\u22123\u00a0°C'))
  it('sizes and counts', () => expect([size(900), size(2_400_000), size(24_000_000), plural(1, 'place'), plural(1200, 'place')]).toEqual(['1 KB', '2.4 MB', '24 MB', '1 place', '1,200 places']))
  it('dates', () => expect([dateWord('2026-12-25'), monthWord(202403)]).toEqual(['25/12/2026', 'March 2024']))
  it('errors, also empty ones', () => expect([new Error('No room.'), new Error(''), null].map(reason)).toEqual(['No room.', 'Something went wrong.', 'Something went wrong.']))
})

describe('words for times', () => {
  const at = (h: number) => NOW + h * HOUR
  it('uses the clock of the place, not of the phone', () => {
    expect(clock(NOW, 'Europe/Vienna')).toBe('13:00')
    expect(clock(NOW, 'Europe/Lisbon')).toBe('12:00')
  })
  it('says today and tomorrow', () => {
    expect([day(at(1), 'UTC', NOW), day(at(24), 'UTC', NOW), day(at(48), 'UTC', NOW)]).toEqual(['today', 'tomorrow', 'Sun 27 Dec'])
  })
  it('is only as precise as a forecast can be', () => {
    expect([0, 3, 7, 11, 15, 21, 31, 50, 250].map((h) => partOfDay(at(h), 'UTC', NOW))).toEqual([
      'midday today', 'this afternoon', 'this evening', 'tonight', 'tonight', 'tomorrow morning', 'tomorrow evening', 'Sunday afternoon', 'Monday 4 January night',
    ])
  })
})

describe('axis', () => {
  it('has a few round steps inside the range', () => {
    for (const [low, high] of [[-3, 11], [0, 1.4], [14, 31], [-22, -9], [5, 9]]) {
      const t = niceTicks(low, high)
      expect(t.length).toBeGreaterThan(1)
      expect(t.length).toBeLessThan(8)
      expect(t[0]).toBeGreaterThanOrEqual(low)
      expect(t.at(-1)!).toBeLessThanOrEqual(high)
    }
  })
})

describe('saved data', () => {
  it('starts fresh from nothing or nonsense', () => {
    for (const bad of [undefined, null, 3, 'x', []]) expect(repair(bad).van.preset).toBe('l3h2')
  })
  it('keeps what is good and replaces what is broken', () => {
    const r = repair({ trips: null, journal: 'no', places: [{ id: 'a' }], van: { height: 199 }, levels: { battery: 0.4 }, filters: { free: true }, trip: 't1', theme: 'night' })
    expect(r.trips).toEqual([])
    expect(r.journal).toEqual([])
    expect(r.places).toHaveLength(1)
    expect(r.van).toMatchObject({ height: 199, length: 599 })
    expect(r.levels).toMatchObject({ battery: 0.4, fresh: 1 })
    expect(r.filters).toMatchObject({ free: true, bridges: true })
    expect(r).toMatchObject({ trip: 't1', theme: 'night' })
  })
})
