import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { autonomy, explain, simulate } from '../../src/lib/stay'
import { FULL, PRESETS, vanFrom, type Van } from '../../src/lib/van'
import { nightOf, readWeather, withoutForecast, type Weather } from '../../src/lib/weather'

const START = Date.UTC(2026, 5, 1, 0)
const HOUR = 3_600_000

/** Fourteen days that are all the same: a temperature, and a sun between 6 and 18 o'clock. */
function sameDays(temp: number, sun = 0, change: Partial<Weather['hours'][0]> = {}): Weather {
  return {
    lat: 47, lon: 0, zone: 'UTC', offset: 0, fetched: START,
    hours: Array.from({ length: 14 * 24 }, (_, i) => {
      const clock = i % 24
      return { t: START + i * HOUR, temp, rain: 0, snow: 0, code: 0, wind: 5, gust: 10, dir: 270, sun: clock >= 6 && clock < 18 ? sun : 0, ...change }
    }),
  }
}
const van = vanFrom('l3h2')
const hoursUntil = (v: Van, w: Weather, id: string, o = {}) => {
  const s = simulate(v, FULL, w, { start: START, sky: 1, ...o })!
  const end = s.resources.find((r) => r.id === id)?.ends
  return end ? (end - START) / HOUR : null
}

describe('how long can I stay?', () => {
  it('does the sums for water and toilet', () => {
    // 2 people, 10 litres each: 100 litres last 5 days; 18 litres of toilet at 2.7 litres each last 3.3 days
    // The forecast comes in hours, so an answer may be one hour off.
    for (const [id, hours] of [['fresh', 120], ['grey', (90 / 17) * 24], ['toilet', 80]] as const)
      expect(Math.abs(hoursUntil(van, sameDays(22), id)! - hours)).toBeLessThanOrEqual(1)
  })
  it('does the sums for the battery without sun', () => {
    // 200 Ah x 12.8 V x 90 % = 2304 Wh, 540 Wh a day at 25 degrees inside: a good four days
    const h = hoursUntil(van, sameDays(22), 'battery')!
    expect(h / 24).toBeGreaterThan(4)
    expect(h / 24).toBeLessThan(4.6)
  })
  it('has an answer without a forecast, close to what full tanks give on the van screen', () => {
    for (const { id } of PRESETS) {
      const v = vanFrom(id)
      const s = simulate(v, FULL, withoutForecast(START), { start: START, sky: 1 })!
      expect([s.heatingHours, s.solarPerDay]).toEqual([0, 0])
      for (const tank of autonomy(v).filter((t) => t.days < 11)) {
        const days = (s.resources.find((r) => r.id === tank.id)!.ends! - START) / HOUR / 24
        // The fridge has it a little easier than at the 25 degrees of the van screen, and at night only the fridge runs.
        expect(Math.abs(days - tank.days), `${id} ${tank.id}`).toBeLessThan(0.17 * tank.days + 0.3)
      }
    }
  })
  it('names the first thing that ends', () => {
    const s = simulate(van, FULL, sameDays(22), { start: START, sky: 1 })!
    expect(s.first?.id).toBe('toilet')
    expect(s.resources.map((r) => r.ends ?? Infinity)).toEqual([...s.resources.map((r) => r.ends ?? Infinity)].sort((a, b) => a - b))
  })
  it('lets the sun carry the battery, and trees take it away', () => {
    expect(hoursUntil(van, sameDays(22, 600), 'battery')).toBeNull()
    expect(hoursUntil(van, sameDays(22, 600), 'battery', { sky: 0.15 })).not.toBeNull()
  })
  it('never gets worse with more sun or a bigger battery', () => {
    let last = 0
    for (const sun of [0, 100, 200, 300, 400]) {
      const h = hoursUntil(van, sameDays(22, sun), 'battery') ?? 9999
      expect(h).toBeGreaterThanOrEqual(last)
      last = h
    }
    expect(hoursUntil({ ...van, batteryAh: 300 }, sameDays(22), 'battery')!).toBeGreaterThan(hoursUntil(van, sameDays(22), 'battery')!)
  })
  it('burns more fuel when it is colder and the walls are thin', () => {
    const gas: Van = { ...van, heating: 'gas' }
    const mild = hoursUntil(gas, sameDays(8), 'gas')!
    const cold = hoursUntil(gas, sameDays(-8), 'gas')!
    const thin = hoursUntil({ ...gas, insulation: 'poor' }, sameDays(-8), 'gas')!
    expect(cold).toBeLessThan(mild)
    expect(thin).toBeLessThan(cold)
    // 24 degrees x 80 W minus two people is about 40 kWh a day, or 3.5 kg of gas: 11 kg last three days
    expect(cold / 24).toBeGreaterThan(2)
    expect(cold / 24).toBeLessThan(4)
  })
  it('counts only half of a lead battery', () => {
    expect(hoursUntil({ ...van, batteryType: 'agm' }, sameDays(22), 'battery')!).toBeLessThan(hoursUntil(van, sameDays(22), 'battery')! * 0.6)
  })
  it('respects the longest allowed stay', () => {
    const s = simulate(van, FULL, sameDays(22), { start: START, sky: 1, maxStay: 24 })!
    expect(s.first).toMatchObject({ id: 'rule', ends: START + 24 * HOUR })
  })
  it('leaves out what is not on board', () => {
    const simple = simulate({ ...vanFrom('mini'), cooksWithGas: false }, FULL, sameDays(22), { start: START, sky: 1 })!
    expect(simple.resources.map((r) => r.id).sort()).toEqual(['battery', 'fresh', 'grey'])
  })
  it('does not guess from half a day of forecast', () => {
    expect(simulate(van, FULL, { ...sameDays(22), hours: sameDays(22).hours.slice(0, 12) }, { start: START, sky: 1 })).toBeNull()
  })
  it('agrees with the simple overview of the van', () => {
    const list = Object.fromEntries(autonomy(van).map((a) => [a.id, a.days]))
    expect(list.fresh).toBe(5)
    expect(list.toilet).toBeCloseTo(3.33, 1)
    expect(list.battery).toBeCloseTo(4.27, 1)
  })
})

describe('the answer in words', () => {
  beforeAll(() => void vi.useFakeTimers({ now: START })) // a Monday
  afterAll(() => void vi.useRealTimers())
  const say = (v: Van, o = {}, rule?: string, w = sameDays(22)) => {
    const options = { start: START, sky: 1, ...o }
    return explain(simulate(v, FULL, w, options)!, v, FULL, w, options, rule)
  }
  it('says what ends, what helps, and until when', () => {
    expect(say(van)).toEqual({
      until: 'Thursday morning', errand: ['toilet'],
      text: 'Then the toilet is full. Empty the toilet, and you can stay until Friday morning.',
    })
  })
  it('knows that a small battery is empty again soon after it was charged', () => {
    const small = { ...van, batteryAh: 60 } // lasts a day and a quarter
    expect(say(small)).toMatchObject({ until: 'tomorrow morning', errand: ['battery'] })
    expect(say(small)!.text).toMatch(/^Then the battery is at its reserve\. Charge it fully, .* and you can stay until Wednesday \w+\.$/)
  })
  it('makes one errand out of things that end together', () => {
    const v = { ...van, batteryAh: 156 }
    expect(say(v)).toMatchObject({ until: 'Thursday morning', errand: expect.arrayContaining(['battery', 'toilet']) })
    expect(say(v)!.text).toMatch(/^Then the (battery is at its reserve and the toilet is full|toilet is full and the battery is at its reserve)\. Take care of both, and you can stay until \w+day \w+\.$/)
  })
  it('gives no advice against a rule', () => {
    expect(say(van, { maxStay: 24 }, 'the one night is over')!.text).toBe('Then the one night is over.')
  })
  it('is silent when nothing ends', () => {
    const endless: Van = { ...van, cooksWithGas: false, freshLitres: 900, greyLitres: 0, toilet: 'none' } // with 200 W on the roof and sun
    expect(say(endless, {}, undefined, sameDays(22, 600))).toBeNull()
  })
})

describe('the night', () => {
  it('runs from evening to nine in the morning', () => {
    const n = nightOf(sameDays(12), START + 14 * HOUR, van)!
    expect(n.hours[0].t).toBe(START + 18 * HOUR)
    expect(n.hours.at(-1)!.t).toBe(START + 33 * HOUR)
    const late = nightOf(sameDays(12), START + 26.5 * HOUR, van)!
    expect(late.hours[0].t).toBe(START + 26 * HOUR)
  })
  const kinds = (w: Weather, v = van, surface?: string) => nightOf(w, START, v, surface)!.tips.map((t) => t.kind)
  it('warns about frost, wind, snow, mud and heat, and is quiet otherwise', () => {
    expect(kinds(sameDays(12))).toEqual([])
    expect(kinds(sameDays(-3))).toEqual(['cold'])
    expect(kinds(sameDays(12, 0, { gust: 60 }))).toEqual(['wind'])
    expect(kinds(sameDays(12, 0, { gust: 52 }))).toEqual([])
    expect(kinds(sameDays(12, 0, { gust: 52 }), vanFrom('bus'))).toEqual(['wind']) // pop-top
    expect(kinds(sameDays(1, 0, { snow: 0.5 }))).toEqual(['snow'])
    expect(kinds(sameDays(12, 0, { rain: 2 }), van, 'grass')).toEqual(['rain'])
    expect(kinds(sameDays(12, 0, { rain: 2 }), van, 'asphalt')).toEqual([])
    expect(kinds(sameDays(24))).toEqual(['heat'])
    expect(kinds(sameDays(16, 0, { code: 95 }))).toEqual(['storm'])
  })
  it('reads an answer with holes at the end', () => {
    const hourly = { time: [0, 3600, 7200], temperature_2m: [5, 6, null], shortwave_radiation: [0, null, null] }
    const w = readWeather({ latitude: 1, longitude: 2, utc_offset_seconds: 3600, timezone: 'Europe/Vienna', hourly })
    expect(w.hours).toHaveLength(2)
    expect(w.hours[1]).toMatchObject({ temp: 6, sun: 0, rain: 0 })
  })
})
