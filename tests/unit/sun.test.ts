import { describe, expect, it } from 'vitest'
import { compassWord } from '../../src/lib/geo'
import { sunPosition, sunTimes } from '../../src/lib/sun'

const at = (text: string) => Date.parse(text)
const minutesApart = (a: number | null, text: string) => Math.abs((a ?? 0) - at(text)) / 60_000
const VIENNA = { lat: 48.21, lon: 16.37 }
const TROMSO = { lat: 69.65, lon: 18.96 }

describe('sun', () => {
  // Published times: 20 March 2026 05:59 and 18:07, 21 June 2026 04:54 and 20:58, 21 December 2026 07:42 and 16:03 (local time).
  it.each([
    ['2026-03-20T12:00Z', '2026-03-20T04:59Z', '2026-03-20T17:07Z'],
    ['2026-06-21T12:00Z', '2026-06-21T02:54Z', '2026-06-21T18:58Z'],
    ['2026-12-21T12:00Z', '2026-12-21T06:42Z', '2026-12-21T15:03Z'],
  ])('rises and sets in Vienna on time (%s)', (noon, rise, set) => {
    const t = sunTimes(at(noon), VIENNA)
    expect(minutesApart(t.rise, rise)).toBeLessThan(4)
    expect(minutesApart(t.set, set)).toBeLessThan(4)
  })
  it('gives the same day from any hour of it', () => {
    const a = sunTimes(at('2026-07-10T01:00Z'), VIENNA)
    const b = sunTimes(at('2026-07-10T21:00Z'), VIENNA)
    expect(a.set).toBeCloseTo(b.set!, -4)
  })
  it('knows midnight sun and polar night', () => {
    expect(sunTimes(at('2026-06-21T12:00Z'), TROMSO)).toEqual({ rise: null, set: null, alwaysUp: true })
    expect(sunTimes(at('2026-12-21T12:00Z'), TROMSO)).toEqual({ rise: null, set: null, alwaysUp: false })
  })
  it('stands in the south at noon and rises in the east at the equinox', () => {
    const noon = sunPosition(at('2026-03-20T11:02Z'), VIENNA)
    expect(noon.azimuth).toBeGreaterThan(177)
    expect(noon.azimuth).toBeLessThan(183)
    expect(noon.altitude).toBeCloseTo(90 - 48.21, 0)
    const { rise } = sunTimes(at('2026-03-20T12:00Z'), VIENNA)
    expect(compassWord(sunPosition(rise!, VIENNA).azimuth)).toBe('east')
  })
})
