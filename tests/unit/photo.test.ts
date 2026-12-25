import { describe, expect, it } from 'vitest'
import { readExif } from '../../src/lib/exif'

/** Builds the start of a JPEG with the date and position a phone would write. */
function photo({ little = true, lat = [47, 48, 36], lon = [13, 2, 24], ns = 'N', ew = 'E', taken = '2026:07:10 18:45:00', before = false } = {}): ArrayBuffer {
  const tiff = new DataView(new ArrayBuffer(400))
  const u16 = (o: number, v: number) => tiff.setUint16(o, v, little)
  const u32 = (o: number, v: number) => tiff.setUint32(o, v, little)
  const words = (o: number, s: string) => [...s].forEach((c, i) => tiff.setUint8(o + i, c.charCodeAt(0)))
  const entry = (o: number, tag: number, type: number, count: number, value: number | string) => {
    u16(o, tag)
    u16(o + 2, type)
    u32(o + 4, count)
    if (typeof value === 'string') words(o + 8, value)
    else u32(o + 8, value)
  }
  words(0, little ? 'II' : 'MM')
  u16(2, 42)
  u32(4, 8)
  u16(8, 2) // two entries: where the camera data and the position are
  entry(10, 0x8769, 4, 1, 60)
  entry(22, 0x8825, 4, 1, 100)
  u16(60, 1)
  entry(62, 0x9003, 2, 20, 200)
  words(200, taken)
  u16(100, 4)
  entry(102, 1, 2, 2, ns)
  entry(114, 2, 5, 3, 240)
  entry(126, 3, 2, 2, ew)
  entry(138, 4, 5, 3, 280)
  lat.forEach((v, i) => (u32(240 + i * 8, v * 100), u32(244 + i * 8, 100)))
  lon.forEach((v, i) => (u32(280 + i * 8, v * 100), u32(284 + i * 8, 100)))

  const body = new Uint8Array(tiff.buffer)
  const head = [0xff, 0xd8, ...(before ? [0xff, 0xe0, 0, 6, 1, 2, 3, 4] : []), 0xff, 0xe1, (body.length + 8) >> 8, (body.length + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]
  return new Uint8Array([...head, ...body, 0xff, 0xda]).buffer
}

describe('facts inside a photo', () => {
  it('reads date and position in both byte orders', () => {
    for (const little of [true, false]) {
      const f = readExif(photo({ little }))
      expect(f.taken).toBe('2026-07-10T18:45')
      expect(f.place!.lat).toBeCloseTo(47.81, 4)
      expect(f.place!.lon).toBeCloseTo(13.04, 4)
    }
  })
  it('knows south and west, and skips other blocks', () => {
    const f = readExif(photo({ ns: 'S', ew: 'W', before: true }))
    expect(f.place!.lat).toBeLessThan(0)
    expect(f.place!.lon).toBeLessThan(0)
  })
  it('takes 0/0 for "no position", as many cameras mean it', () => {
    expect(readExif(photo({ lat: [0, 0, 0], lon: [0, 0, 0] })).place).toBeUndefined()
  })
  it('never fails on other or damaged files', () => {
    expect(readExif(new ArrayBuffer(0))).toEqual({})
    expect(readExif(new TextEncoder().encode('this is a text, not a photo').buffer as ArrayBuffer)).toEqual({})
    const whole = photo()
    for (let n = 1; n < whole.byteLength; n += 7) expect(() => readExif(whole.slice(0, n))).not.toThrow()
  })
})
