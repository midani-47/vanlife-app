/** How the app talks to the free services: patiently, and with short questions. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { townOf } from '../../src/lib/search'
import { getWeather } from '../../src/lib/weather'

const forecast = {
  latitude: 47.8, longitude: 13.04, utc_offset_seconds: 3600, timezone: 'Europe/Vienna',
  hourly: { time: [0, 3600], temperature_2m: [4, null] },
}
const answers = (...list: [number, unknown][]) => {
  const ask = vi.fn(async (_url: string) => {
    const [status, body] = list.length > 1 ? list.shift()! : list[0]
    return new Response(JSON.stringify(body), { status })
  })
  vi.stubGlobal('fetch', ask)
  return ask
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('weather', () => {
  it('asks again when the service is busy for a moment', async () => {
    const ask = answers([503, {}], [200, forecast])
    const weather = getWeather({ lat: 47.801, lon: 13.041 })
    await vi.advanceTimersByTimeAsync(1000)
    expect((await weather).hours).toHaveLength(1)
    expect(ask).toHaveBeenCalledTimes(2)
  })
  it('gives up after three tries and can be asked again later', async () => {
    const ask = answers([503, {}])
    const weather = getWeather({ lat: 10, lon: 10 })
    const failed = expect(weather).rejects.toThrow('503')
    await vi.advanceTimersByTimeAsync(5000)
    await failed
    expect(ask).toHaveBeenCalledTimes(3)
    answers([200, forecast])
    expect((await getWeather({ lat: 10, lon: 10 })).zone).toBe('Europe/Vienna')
  })
  it('does not repeat a wrong question', async () => {
    const ask = answers([400, {}])
    await expect(getWeather({ lat: 20, lon: 20 })).rejects.toThrow('400')
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('sends the position only roughly', async () => {
    const ask = answers([200, forecast])
    await getWeather({ lat: 47.123456, lon: 13.987654 })
    expect(ask.mock.calls[0][0]).toContain('latitude=47.12&longitude=13.99&')
  })
})

describe('the town of a point', () => {
  const found = (properties: object) => answers([200, { features: [{ geometry: { coordinates: [13, 47] }, properties }] }])
  it('is the town, not the church tower next to it', async () => {
    found({ name: 'Bell tower', city: 'Salzburg', type: 'house' })
    expect(await townOf({ lat: 47.8, lon: 13.04 })).toBe('Salzburg')
  })
  it('is the name itself if a town was found', async () => {
    found({ name: 'Hallstatt', city: 'Gmunden', type: 'city' })
    expect(await townOf({ lat: 47.56, lon: 13.65 })).toBe('Hallstatt')
  })
  it('falls back to what there is', async () => {
    found({ name: 'Lonely hut', type: 'house' })
    expect(await townOf({ lat: 47, lon: 13 })).toBe('Lonely hut')
    answers([200, { features: [] }])
    expect(await townOf({ lat: 0, lon: 0 })).toBe(null)
  })
})
