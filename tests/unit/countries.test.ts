import { describe, expect, it } from 'vitest'
import { acrossTheBorder, borderShapes, COUNTRIES, countriesAlong, country, countryAt, countryBounds, STATUS_WORDS } from '../../src/lib/countries'
import rules from '../../src/data/rules.json'

describe('which country is this?', () => {
  it.each<[string, number, number, string | null]>([
    ['Vienna', 48.21, 16.37, 'AT'], ['Salzburg', 47.8, 13.04, 'AT'], ['Freilassing', 47.84, 12.97, 'DE'], ['Bregenz', 47.5, 9.75, 'AT'],
    ['Konstanz', 47.68, 9.17, 'DE'], ['Zurich', 47.37, 8.54, 'CH'], ['Vaduz', 47.14, 9.52, 'LI'], ['Strasbourg', 48.57, 7.75, 'FR'],
    ['Trieste', 45.65, 13.78, 'IT'], ['Ljubljana', 46.05, 14.5, 'SI'], ['Dubrovnik', 42.65, 18.09, 'HR'], ['Copenhagen', 55.68, 12.57, 'DK'],
    ['Malmo', 55.6, 13.0, 'SE'], ['Tromso', 69.65, 18.96, 'NO'], ['Reykjavik', 64.14, -21.9, 'IS'], ['Palma', 39.57, 2.65, 'ES'],
    ['Ajaccio', 41.93, 8.74, 'FR'], ['Cagliari', 39.22, 9.12, 'IT'], ['Heraklion', 35.33, 25.14, 'GR'], ['Istanbul', 41.01, 28.95, 'TR'], ['Lagos', 37.1, -8.67, 'PT'],
    ['Edinburgh', 55.95, -3.19, 'GB-SCT'], ['Glasgow', 55.86, -4.25, 'GB-SCT'], ['Inverness', 57.48, -4.22, 'GB-SCT'], ['Portree', 57.41, -6.19, 'GB-SCT'],
    ['Dumfries', 55.07, -3.6, 'GB-SCT'], ['Stranraer', 54.9, -5.03, 'GB-SCT'], ['Jedburgh', 55.48, -2.55, 'GB-SCT'], ['Campbeltown', 55.42, -5.6, 'GB-SCT'], ['Port Ellen', 55.63, -6.19, 'GB-SCT'],
    ['Carlisle', 54.89, -2.93, 'GB'], ['Berwick', 55.77, -2.01, 'GB'], ['Newcastle', 54.97, -1.61, 'GB'], ['Alnwick', 55.41, -1.7, 'GB'], ['Cardiff', 51.48, -3.18, 'GB'], ['Penzance', 50.12, -5.54, 'GB'], ['Newport, Wight', 50.7, -1.29, 'GB'],
    ['Belfast', 54.6, -5.93, 'GB-NIR'], ['Dublin', 53.35, -6.26, 'IE'], ['Letterkenny', 54.95, -7.73, 'IE'],
    ['the Bay of Biscay', 45, -6, null], ['the North Sea', 56.5, 3.5, null],
  ])('%s', (_name, lat, lon, cc) => {
    expect(countryAt({ lat, lon })).toBe(cc)
  })
  it('says when a border is too close to be sure', () => {
    expect(acrossTheBorder({ lat: 47.47, lon: 9.73 }, 'AT')).toBeNull() // Dornbirn side of Bregenz
    expect(acrossTheBorder({ lat: 47.8, lon: 13.04 }, 'AT')).toBeNull() // centre of Salzburg
    expect(acrossTheBorder({ lat: 47.664, lon: 9.18 }, 'DE')).toBe('CH') // centre of Konstanz
    expect(acrossTheBorder({ lat: 48.573, lon: 7.8 }, 'FR')).toBe('DE') // bridge at Strasbourg
  })
  it('lists the countries along a road in order', () => {
    const line: [number, number][] = Array.from({ length: 200 }, (_, i) => [11.58 + (i * (11.35 - 11.58)) / 199, 48.14 + (i * (46.5 - 48.14)) / 199])
    expect(countriesAlong(line)).toEqual(['DE', 'AT', 'IT'])
  })
  it('knows the box of a country', () => {
    const at = countryBounds('AT')!
    expect(at.w).toBeCloseTo(9.5, 0)
    expect(at.e).toBeCloseTo(17.1, 0)
    expect(countryBounds('FR')!.w).toBeGreaterThan(-6)
    expect(countryBounds('GB-SCT')!.s).toBeGreaterThan(54.5)
    expect(countryBounds('XX')).toBeNull()
  })
  it('has a shape for every country with rules', () => {
    const shapes = new Set(borderShapes.features.map((f) => f.properties.cc))
    expect(COUNTRIES.filter((c) => !shapes.has(c.cc)).map((c) => c.cc)).toEqual([])
  })
})

describe('the rules', () => {
  it('cover 37 countries, each once', () => {
    expect(COUNTRIES).toHaveLength(37)
    expect(new Set(COUNTRIES.map((c) => c.cc)).size).toBe(37)
    expect(rules.checked).toMatch(/^\d\d\/\d\d\/\d{4}$/)
    expect(country('GB-NIR')).toBeUndefined()
  })
  it.each(COUNTRIES)('$name is complete', (c) => {
    expect(STATUS_WORDS[c.status]).toBeDefined()
    expect(c.short.length).toBeLessThan(110)
    expect(c.detail.length).toBeGreaterThan(40)
    expect(['high', 'medium', 'low']).toContain(c.certainty)
    expect(c.sources.length).toBeGreaterThan(0)
    for (const s of c.sources) {
      expect(s.url).toMatch(/^https?:\/\//)
      expect(s.quote.length).toBeGreaterThan(8)
      expect(s.publisher).not.toBe('')
    }
    expect(c.roads.url).toMatch(/^https?:\/\//)
    if (c.certainty === 'high') expect(c.sources.length).toBeGreaterThan(1)
  })
})
