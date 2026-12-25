/** Position of the sun, after the NOAA solar equations. Good to about a minute in Europe. */
import type { LatLon } from './geo'

const RAD = Math.PI / 180
const DAY = 86_400_000

function solar(ms: number) {
  const jc = (ms / DAY + 2440587.5 - 2451545) / 36525
  const meanLon = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360
  const anomaly = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
  const ecc = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
  const centre =
    Math.sin(anomaly * RAD) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * anomaly * RAD) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * anomaly * RAD) * 0.000289
  const omega = 125.04 - 1934.136 * jc
  const lon = meanLon + centre - 0.00569 - 0.00478 * Math.sin(omega * RAD)
  const tilt =
    23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega * RAD)
  const declination = Math.asin(Math.sin(tilt * RAD) * Math.sin(lon * RAD))
  const y = Math.tan((tilt / 2) * RAD) ** 2
  const eqTime =
    (4 / RAD) *
    (y * Math.sin(2 * meanLon * RAD) -
      2 * ecc * Math.sin(anomaly * RAD) +
      4 * ecc * y * Math.sin(anomaly * RAD) * Math.cos(2 * meanLon * RAD) -
      0.5 * y * y * Math.sin(4 * meanLon * RAD) -
      1.25 * ecc * ecc * Math.sin(2 * anomaly * RAD))
  return { declination, eqTime }
}

/** Height above the horizon and compass direction of the sun, in degrees. */
export function sunPosition(ms: number, p: LatLon): { altitude: number; azimuth: number } {
  const { declination, eqTime } = solar(ms)
  const minutes = (ms % DAY) / 60_000
  const hourAngle = ((minutes + eqTime + 4 * p.lon) / 4 - 180) * RAD
  const la = p.lat * RAD
  const sinAlt = Math.sin(la) * Math.sin(declination) + Math.cos(la) * Math.cos(declination) * Math.cos(hourAngle)
  const altitude = Math.asin(Math.max(-1, Math.min(1, sinAlt)))
  const azimuth = Math.atan2(
    -Math.sin(hourAngle),
    Math.tan(declination) * Math.cos(la) - Math.sin(la) * Math.cos(hourAngle),
  )
  return { altitude: altitude / RAD, azimuth: (azimuth / RAD + 360) % 360 }
}

/**
 * Sunrise and sunset for the local solar day around a moment.
 * In the far north the sun may stay up or down all day; then both are null.
 */
export function sunTimes(ms: number, p: LatLon): { rise: number | null; set: number | null; alwaysUp: boolean } {
  const shift = (p.lon / 360) * DAY
  const midnight = Math.floor((ms + shift) / DAY) * DAY - shift
  let rise: number | null = midnight + DAY / 4
  let set: number | null = midnight + (3 * DAY) / 4
  let alwaysUp = false
  for (const which of ['rise', 'set'] as const) {
    let t = (which === 'rise' ? rise : set) as number
    for (let i = 0; i < 4; i++) {
      const { declination, eqTime } = solar(t)
      const la = p.lat * RAD
      const cosH = (Math.cos(90.833 * RAD) - Math.sin(la) * Math.sin(declination)) / (Math.cos(la) * Math.cos(declination))
      if (cosH > 1 || cosH < -1) return { rise: null, set: null, alwaysUp: cosH < -1 }
      const h = Math.acos(cosH) / RAD
      const noon = midnight + shift + (720 - 4 * p.lon - eqTime) * 60_000
      t = which === 'rise' ? noon - h * 4 * 60_000 : noon + h * 4 * 60_000
    }
    if (which === 'rise') rise = t
    else set = t
  }
  return { rise, set, alwaysUp }
}
