import { describe, expect, it } from 'vitest'
import { openOn, parseStay, readableHours } from '../../src/lib/hours'

const JULY = new Date(2026, 6, 15)
const JANUARY = new Date(2026, 0, 15)

describe('season', () => {
  it.each([
    ['24/7', 'open', 'open'],
    ['Apr-Oct', 'open', 'closed'],
    ['Apr 1-Oct 31', 'open', 'closed'],
    ['Apr 01-Oct 31: 08:00-20:00', 'open', 'closed'],
    ['Oct-Apr', 'closed', 'open'],
    ['Nov-Mar off', 'open', 'closed'],
    ['24/7; Dec-Feb off', 'open', 'closed'],
    ['May 15 - Sep 15', 'open', 'closed'],
    ['Mo-Su 08:00-22:00', 'open', 'open'],
    ['Mo-Fr 08:00-18:00; Sa,Su off', 'open', 'open'],
    ['seasonal: summer', 'open', 'closed'],
    ['Easter-Oct', 'unknown', 'unknown'],
    ['on request', 'unknown', 'unknown'],
    ['2026 Apr 01-2026 Oct 31', 'unknown', 'unknown'],
    ['', 'unknown', 'unknown'],
  ])('"%s" is %s in July and %s in January', (text, july, january) => {
    expect(openOn(text, JULY)).toBe(july)
    expect(openOn(text, JANUARY)).toBe(january)
  })
  it('counts the last day of the season', () => {
    expect(openOn('Apr 1-Oct 31', new Date(2026, 9, 31))).toBe('open')
    expect(openOn('Apr 1-Oct 31', new Date(2026, 10, 1))).toBe('closed')
    expect(openOn('Dec', new Date(2026, 11, 31))).toBe('open')
  })
  it('can be read by people', () => {
    expect(readableHours('Apr-Oct')).toBe('April to October')
    expect(readableHours('May 15-Sep 15')).toBe('15 May to 15 September')
    expect(readableHours('24/7')).toBe('Open all year, day and night')
    expect(readableHours('Mo-Fr 08:00-18:00')).toBe('Mo-Fr 08:00-18:00')
  })
})

describe('longest stay', () => {
  it.each([
    ['48 hours', 48], ['24h', 24], ['3 days', 72], ['1 night', 24], ['max 2 nights', 48], ['30 min', 0.5], ['1 week', 168], ['no', null], ['ask', null], [undefined, null],
  ])('%s', (text, hours) => {
    expect(parseStay(text)).toBe(hours)
  })
})
