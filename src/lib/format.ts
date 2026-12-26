/** Numbers and times the way people say them. 24-hour clock, metric units, and never a line break between a number and its unit. */

export function km(x: number): string {
  if (x < 0.95) return `${Math.max(50, Math.round((x * 1000) / 50) * 50)}\u00a0m`
  return x < 10 ? `${x.toFixed(1)}\u00a0km` : `${Math.round(x).toLocaleString('en-GB')}\u00a0km`
}

export function duration(hours: number): string {
  const minutes = Math.round(hours * 60)
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = Math.round((minutes % 60) / 5) * 5
  if (m === 60) return `${h + 1} h`
  return m ? `${h} h ${m} min` : `${h} h`
}

export const clock = (t: number, zone?: string) =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(t)

const dayKey = (t: number, zone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(t)

/** "today", "tomorrow" or "Sun 27 Dec". */
export function day(t: number, zone?: string, now = Date.now()): string {
  if (dayKey(t, zone) === dayKey(now, zone)) return 'today'
  if (dayKey(t, zone) === dayKey(now + 86_400_000, zone)) return 'tomorrow'
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }).format(t).replace(',', '')
}

/** "Sunday evening": how precise a forecast for days ahead really is. */
export function partOfDay(t: number, zone?: string, now = Date.now()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: zone }).format(t))
  const part = hour < 5 ? 'night' : hour < 11 ? 'morning' : hour < 14 ? 'midday' : hour < 18 ? 'afternoon' : hour < 22 ? 'evening' : 'night'
  // Two in the morning still belongs to the night before.
  const base = hour < 5 ? t - 6 * 3_600_000 : t
  const d = day(base, zone, now)
  if (d === 'today') return part === 'night' ? 'tonight' : `this ${part}`.replace('this midday', 'midday today')
  if (d === 'tomorrow') return `tomorrow ${part}`
  const far = t - now > 6 * 86_400_000
  const name = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: zone, ...(far ? { day: 'numeric', month: 'long' } : {}) }).format(base)
  return `${name} ${part}`
}

export function days(hours: number): string {
  if (hours < 36) return `${Math.round(hours)} hours`
  const d = hours / 24
  return `${d < 10 ? d.toFixed(1).replace(/\.0$/, '') : Math.round(d)} days`
}

export const degrees = (x: number) => `${Math.round(x)}\u00a0°C`.replace('-', '\u2212')
export const percent = (x: number) => `${Math.round(x * 100)} %`
export const count = (n: number) => n.toLocaleString('en-GB')
export const plural = (n: number, one: string, many = one + 's') => `${count(n)} ${n === 1 ? one : many}`
export const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`)

/** What to tell people about an error. Browsers sometimes hand over an empty one. */
export const reason = (e: unknown) => (e instanceof Error && e.message) || 'Something went wrong.'

/** "2026-12-25" -> "25/12/2026" */
export const dateWord = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
/** 202403 -> "March 2024" */
export const monthWord = (yyyymm: number) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(Math.floor(yyyymm / 100), (yyyymm % 100) - 1, 15))
