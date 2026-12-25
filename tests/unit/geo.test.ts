import { describe, expect, it } from 'vitest'
import { bearing, boundsAround, compassWord, decodePolyline, distanceKm, LineIndex, pointAtKm, cumulativeKm, simplify, tileOf, tilesInBounds, type Line } from '../../src/lib/geo'
import tiles from '../shared/tiles.json'

const VIENNA = { lat: 48.2082, lon: 16.3738 }
const SALZBURG = { lat: 47.8095, lon: 13.055 }

describe('distance and direction', () => {
  it('knows how far Vienna is from Salzburg', () => {
    expect(distanceKm(VIENNA, SALZBURG)).toBeGreaterThan(248)
    expect(distanceKm(VIENNA, SALZBURG)).toBeLessThan(254)
    expect(distanceKm(VIENNA, VIENNA)).toBe(0)
  })
  it('names the direction', () => {
    expect(compassWord(bearing(VIENNA, SALZBURG))).toBe('west')
    expect(compassWord(bearing(SALZBURG, VIENNA))).toBe('east')
    expect(compassWord(-10)).toBe('north')
    expect(compassWord(359)).toBe('north')
    expect(compassWord(135)).toBe('south-east')
  })
})

describe('map tiles', () => {
  it.each(tiles)('$name at zoom $zoom is the tile the data pipeline uses', (t) => {
    expect(tileOf(t.lat, t.lon, t.zoom)).toEqual({ x: t.x, y: t.y })
  })
  it('stays inside the map at the edges', () => {
    expect(tileOf(90, 180, 3)).toEqual({ x: 7, y: 0 })
    expect(tileOf(-90, -180, 3)).toEqual({ x: 0, y: 7 })
  })
  it('lists every tile an area touches', () => {
    expect(tilesInBounds(boundsAround(VIENNA, 0.1), 7)).toEqual([{ x: 69, y: 44 }])
    const four = tilesInBounds({ w: -0.1, e: 0.1, s: -0.1, n: 0.1 }, 7)
    expect(four).toHaveLength(4)
  })
})

describe('lines', () => {
  it('decodes the example from the documentation of the format', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]])
  })
  const straight: Line = Array.from({ length: 101 }, (_, i) => [10 + i * 0.01, 47])
  it('measures along a line', () => {
    const cum = cumulativeKm(straight)
    const all = distanceKm({ lat: 47, lon: 10 }, { lat: 47, lon: 11 })
    expect(cum[100]).toBeCloseTo(all, 0)
    expect(pointAtKm(straight, cum, cum[50]).lon).toBeCloseTo(10.5, 3)
    expect(pointAtKm(straight, cum, -5)).toEqual({ lon: 10, lat: 47 })
    expect(pointAtKm(straight, cum, 9999)).toEqual({ lon: 11, lat: 47 })
  })
  it('finds what lies next to a line, and where', () => {
    const index = new LineIndex(straight)
    const hit = index.near({ lat: 47.01, lon: 10.5 }, 2)
    expect(hit?.offKm).toBeCloseTo(1.11, 1)
    expect(hit?.atKm).toBeCloseTo(index.km / 2, 0)
    expect(index.near({ lat: 47.1, lon: 10.5 }, 2)).toBeNull()
    expect(index.near({ lat: 47, lon: 12 }, 5)).toBeNull()
  })
  it('gives the same answer as comparing with every segment', () => {
    const wild: Line = [[10, 47], [10.2, 47.3], [10.21, 47.1], [10.6, 47.12], [10.6, 46.9], [10.05, 46.95]]
    const index = new LineIndex(wild)
    for (let i = 0; i < 60; i++) {
      const p = { lat: 46.9 + ((i * 37) % 50) / 100, lon: 9.95 + ((i * 53) % 70) / 100 }
      const fine = wild.slice(1).flatMap((b, k) => Array.from({ length: 400 }, (_, s) => ({ lon: wild[k][0] + ((b[0] - wild[k][0]) * s) / 399, lat: wild[k][1] + ((b[1] - wild[k][1]) * s) / 399 })))
      const slow = Math.min(...fine.map((q) => distanceKm(p, q)))
      const quick = index.near(p, 60)
      expect(Math.abs(quick!.offKm - slow)).toBeLessThan(0.15)
    }
  })
  it('drops points that change nothing and keeps corners', () => {
    expect(simplify(straight, 10)).toEqual([straight[0], straight[100]])
    const corner: Line = [[10, 47], [10.5, 47], [10.5, 47.5]]
    expect(simplify(corner, 10)).toEqual(corner)
  })
})
