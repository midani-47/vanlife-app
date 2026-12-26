import { describe, expect, it } from 'vitest'
import { atClock, knownZone, offsetAt, zoneOf } from '../../src/lib/zones'

const HOUR = 3_600_000
const WINTER = Date.UTC(2026, 0, 15, 12)
const SUMMER = Date.UTC(2026, 6, 15, 12)
const hours = (lat: number, lon: number, t: number) => offsetAt(t, zoneOf({ lat, lon })) / HOUR

describe('the clock at a place', () => {
  it.each([
    ['Vienna', 48.21, 16.37, 1, 2], ['Lisbon', 38.72, -9.14, 0, 1], ['Edinburgh', 55.95, -3.19, 0, 1], ['Athens', 37.98, 23.73, 2, 3],
    ['Istanbul', 41.01, 28.98, 3, 3], ['Tenerife', 28.29, -16.63, 0, 1], ['Kaliningrad', 54.71, 20.51, 2, 2], ['Reykjavik', 64.15, -21.94, 0, 0],
    ['Tromso', 69.65, 18.96, 1, 2],
  ])('%s', (_name, lat, lon, winter, summer) => {
    expect(hours(lat, lon, WINTER)).toBe(winter)
    expect(hours(lat, lon, SUMMER)).toBe(summer)
  })
  it('follows the sun, or this device, in the rest of the world', () => {
    for (const lon of [-120, -75, 0, 100, 151]) expect(Math.abs(hours(-20, lon, WINTER) - lon / 15)).toBeLessThanOrEqual(3)
  })
  it('replaces a zone that this browser does not know by one with the same clock', () => {
    expect(knownZone('Europe/Vienna', 3600)).toBe('Europe/Vienna')
    for (const h of [-3, 0, 11]) expect(offsetAt(WINTER, knownZone('New/Zone', h * 3600)) / HOUR).toBe(h)
    expect(knownZone('New/Zone', 5.75 * 3600)).toBeUndefined()
  })
  it('finds the moment for a time on the clock, also around the change to summer time', () => {
    for (const day of [28, 29, 30]) {
      const shown = Date.UTC(2026, 2, day, 10)
      const t = atClock(shown, 'Europe/Berlin')
      expect(t + offsetAt(t, 'Europe/Berlin')).toBe(shown)
    }
    expect(atClock(Date.UTC(2026, 2, 28, 10), 'Europe/Berlin')).toBe(Date.UTC(2026, 2, 28, 9))
    expect(atClock(Date.UTC(2026, 2, 29, 10), 'Europe/Berlin')).toBe(Date.UTC(2026, 2, 29, 8))
  })
})
