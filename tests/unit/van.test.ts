import { describe, expect, it } from 'vitest'
import { matches, plateText, START_FILTERS } from '../../src/lib/filter'
import { SLEEP_BITS, type SleepFact, type Spot } from '../../src/lib/spots'
import { fit, FULL, load, metres, PRESETS, tooLow, vanFrom, wire } from '../../src/lib/van'

const bits = (...names: SleepFact[]) => names.reduce((sum, n) => sum | (1 << SLEEP_BITS.indexOf(n)), 0)
const spot = (x: Partial<Spot> = {}): Spot => ({ id: 'n1', kind: 'campsite', name: 'Lake', lat: 47, lon: 13, yes: 0, no: 0, ...x })
const van = vanFrom('l3h2') // 5.99 m long, 2.65 m high, 3.5 t
const JULY = new Date(2026, 6, 15)

describe('does the van fit?', () => {
  it('says no with the reason', () => {
    expect(fit(van, spot({ maxHeight: 2.2 }), JULY)).toMatchObject({ ok: false, why: ['Height limit 2.2 m, your van is 2.65 m'] })
    expect(fit(van, spot({ maxLength: 5 }), JULY).ok).toBe(false)
    expect(fit(van, spot({ maxWeight: 2.8 }), JULY).why[0]).toContain('registered for 3.5 t')
    expect(fit(van, spot({ no: bits('motorhome'), yes: bits('tent') }), JULY)).toMatchObject({ ok: false, why: ['For tents only'] })
  })
  it('says yes when there is a reason to', () => {
    expect(fit(van, spot({ maxHeight: 3 }), JULY).ok).toBe(true)
    expect(fit(van, spot({ yes: bits('motorhome') }), JULY).ok).toBe(true)
    expect(fit(van, spot({ kind: 'stopover' }), JULY).ok).toBe(true)
  })
  it('admits when nothing is known', () => {
    expect(fit(van, spot(), JULY)).toMatchObject({ ok: null, open: 'unknown' })
  })
  it('wants five centimetres of air under a bridge', () => {
    expect(tooLow(van, 260)).toBe(true)
    expect(tooLow(van, 269)).toBe(true)
    expect(tooLow(van, 270)).toBe(false)
  })
})

describe('filters', () => {
  const f = START_FILTERS
  it('hide what does not fit, but not what is unknown', () => {
    expect(matches(spot(), f, van, JULY)).toBe(true)
    expect(matches(spot({ maxHeight: 2 }), f, van, JULY)).toBe(false)
    expect(matches(spot({ maxHeight: 2 }), { ...f, fits: false }, van, JULY)).toBe(true)
  })
  it('take "free" and "has water" at their word', () => {
    expect(matches(spot(), { ...f, free: true }, van, JULY)).toBe(false)
    expect(matches(spot({ no: bits('fee') }), { ...f, free: true }, van, JULY)).toBe(true)
    expect(matches(spot({ yes: bits('water') }), { ...f, needs: ['water'] }, van, JULY)).toBe(true)
    expect(matches(spot({ yes: bits('water') }), { ...f, needs: ['water', 'dump'] }, van, JULY)).toBe(false)
  })
  it('hide closed places only when asked', () => {
    const winter = spot({ hours: 'Nov-Mar' })
    expect(matches(winter, f, van, JULY)).toBe(true)
    expect(matches(winter, { ...f, open: true }, van, JULY)).toBe(false)
  })
})

describe('price plate', () => {
  it.each([
    [spot({ no: bits('fee') }), 'free'], [spot({ charge: '12 EUR' }), '12 €'], [spot({ charge: '8.50 €/24h' }), '8.50 €'], [spot({ charge: '20 CHF' }), '20 CHF'],
    [spot({ charge: '15' }), ''], [spot({ charge: 'ask' }), ''], [spot({ charge: '0 EUR' }), ''], [spot({ yes: bits('fee') }), ''],
    [spot({ charge: 'DKK 150' }), '150 DKK'], [spot({ charge: '£20' }), '£20'], [spot({ charge: '20 GBP' }), '£20'], [spot({ charge: '1500 ISK per adult' }), '1500 ISK'],
    [spot({ charge: '€10 - €25' }), 'from 10 €'], [spot({ charge: '60-65 GBP' }), 'from £60'], [spot({ charge: '10 euros' }), '10 €'], [spot({ charge: '15 tryouts' }), ''],
  ])('%#', (s, text) => expect(plateText(s)).toBe(text))
})

describe('weight', () => {
  it('adds up what is on board', () => {
    const w = load(van, FULL)
    // 2 people 150, 100 l water, 11 kg gas plus bottles 24, luggage 120
    expect(w.parts).toEqual({ people: 150, water: 100, gas: 24, luggage: 120, bikes: 0 })
    expect(w.total).toBe(2900 + 394)
    expect(w.left).toBe(206)
  })
  it('warns by a negative rest', () => {
    expect(load({ ...van, people: 5 }, FULL).left).toBeLessThan(0)
  })
})

describe('cable and fuse', () => {
  it('works for a fridge', () => {
    const w = wire(60, 12, 4) // 5 A
    expect(w.fuse).toBe(7.5)
    expect(w.cable).toBe(2.5)
    expect(w.loss! / 12).toBeLessThan(0.025)
  })
  it('gets thicker with distance, and says why', () => {
    expect(wire(60, 12, 8).cable!).toBeGreaterThan(wire(60, 12, 2).cable!)
    expect(wire(60, 12, 8).longCable).toBe(true)
    expect(wire(2000, 12, 0.5).longCable).toBe(false)
  })
  it('never lets a fuse outlast its cable, and admits when nothing fits', () => {
    for (const watts of [5, 60, 150, 400, 800, 1200, 2000, 3000])
      for (const m of [0.5, 1, 3, 6]) {
        const w = wire(watts, 12, m)
        if (!w.cable || !w.fuse) continue
        expect(w.fuse).toBeGreaterThanOrEqual(w.amps * 1.25)
        expect(w.amps / w.cable).toBeLessThanOrEqual(3)
        expect(w.cable * 5).toBeGreaterThanOrEqual(w.fuse)
      }
    expect(wire(9000, 12, 2).fuse).toBeNull()
  })
})

describe('presets', () => {
  it.each(PRESETS)('$label is plausible', (p) => {
    expect(p.length).toBeGreaterThan(400)
    expect(p.length).toBeLessThan(900)
    expect(p.height).toBeGreaterThan(150)
    expect(p.height).toBeLessThan(350)
    expect(p.maxMass - p.emptyMass).toBeGreaterThan(300)
  })
  it('keeps your settings when you change the size', () => {
    const own = { ...van, name: 'Berta', people: 4, waterPerDay: 7 }
    expect(vanFrom('bus', own)).toMatchObject({ name: 'Berta', people: 4, waterPerDay: 7, preset: 'bus', height: 199 })
  })
  it('writes metres without useless zeros', () => {
    expect([metres(265), metres(260), metres(300)]).toEqual(['2.65 m', '2.6 m', '3.0 m'])
  })
})
