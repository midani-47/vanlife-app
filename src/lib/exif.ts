/** Reads place and time out of a photo, on the device, without a library. */
import type { LatLon } from './geo'

export type PhotoFacts = { taken?: string; place?: LatLon }

/** A JPEG starts with a chain of blocks; the one marked "Exif" holds the facts. */
export function readExif(buffer: ArrayBuffer): PhotoFacts {
  try {
    const v = new DataView(buffer)
    if (v.byteLength < 12 || v.getUint16(0) !== 0xffd8) return {}
    let at = 2
    while (at + 8 < v.byteLength) {
      const marker = v.getUint16(at)
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) return readTiff(v, at + 10)
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return {}
      at += 2 + v.getUint16(at + 2)
    }
  } catch {
    // Damaged or unusual file: a photo without facts is fine.
  }
  return {}
}

type Entry = { count: number; at: number }

function readTiff(v: DataView, base: number): PhotoFacts {
  const little = v.getUint16(base) === 0x4949
  const u16 = (o: number) => v.getUint16(base + o, little)
  const u32 = (o: number) => v.getUint32(base + o, little)
  const entries = (offset: number) => {
    const out = new Map<number, Entry>()
    const n = u16(offset)
    for (let i = 0; i < n; i++) {
      const o = offset + 2 + i * 12
      out.set(u16(o), { count: u32(o + 4), at: o + 8 })
    }
    return out
  }
  const words = (e?: Entry) => {
    if (!e) return ''
    const start = e.count > 4 ? u32(e.at) : e.at
    let s = ''
    for (let i = 0; i < Math.min(e.count, 64); i++) {
      const c = v.getUint8(base + start + i)
      if (!c) break
      s += String.fromCharCode(c)
    }
    return s
  }
  const degrees = (e?: Entry) => {
    if (!e || e.count < 3) return NaN
    const o = u32(e.at)
    const part = (i: number) => u32(o + i * 8) / (u32(o + i * 8 + 4) || 1)
    return part(0) + part(1) / 60 + part(2) / 3600
  }

  const facts: PhotoFacts = {}
  const main = entries(u32(4))
  const exif = main.get(0x8769)
  if (exif) {
    const m = words(entries(u32(exif.at)).get(0x9003)).match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/)
    if (m && m[1] !== '0000') facts.taken = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`
  }
  const gps = main.get(0x8825)
  if (gps) {
    const g = entries(u32(gps.at))
    const lat = degrees(g.get(2)) * (words(g.get(1)) === 'S' ? -1 : 1)
    const lon = degrees(g.get(4)) * (words(g.get(3)) === 'W' ? -1 : 1)
    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
      facts.place = { lat, lon }
  }
  return facts
}
