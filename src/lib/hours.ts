/**
 * Reads the season out of an OpenStreetMap opening_hours text.
 *
 * The full grammar is huge. For "can I sleep there tonight?" only the months
 * matter, so this reads month ranges and "off" rules and says "unknown" for
 * everything it is not sure about. A wrong "closed" is worse than a question
 * mark.
 */
export type Open = 'open' | 'closed' | 'unknown'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS_BEFORE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
const SEASONS: Record<string, [number, number]> = {
  spring: [59, 150],
  summer: [151, 272],
  autumn: [243, 333],
  fall: [243, 333],
  winter: [334, 58],
}

type Range = { from: number; to: number }

const dayOfYear = (month: number, day: number) => DAYS_BEFORE[month] + day - 1
const lastDay = (month: number) => (month === 11 ? 364 : DAYS_BEFORE[month + 1] - 1)
const inside = (d: number, r: Range) => (r.from <= r.to ? d >= r.from && d <= r.to : d >= r.from || d <= r.to)

const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
const RANGE = new RegExp(`${MONTH}\\s*(\\d{1,2})?(?![:\\d])\\s*(?:(-|\\u2013)\\s*(?:${MONTH}\\s*)?(\\d{1,2})?(?![:\\d]))?`, 'g')

function ranges(rule: string): Range[] {
  const out: Range[] = []
  for (const m of rule.matchAll(RANGE)) {
    const m1 = MONTHS.indexOf(m[1])
    const d1 = m[2] ? Number(m[2]) : 0
    const from = dayOfYear(m1, d1 || 1)
    if (!m[3]) {
      out.push({ from, to: d1 ? from : lastDay(m1) })
      continue
    }
    const m2 = m[4] ? MONTHS.indexOf(m[4]) : m1
    const d2 = m[5] ? Number(m[5]) : 0
    out.push({ from, to: d2 ? dayOfYear(m2, d2) : lastDay(m2) })
  }
  return out
}

export function openOn(text: string | undefined, date: Date): Open {
  if (!text) return 'unknown'
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim()
  if (t === '24/7' || t === 'mo-su' || t === 'mo-su 00:00-24:00' || t === '00:00-24:00') return 'open'
  if (/easter|week|sunrise|sunset|ph|sh/.test(t.replace(/ph off/g, '')) && !new RegExp(MONTH).test(t)) return 'unknown'
  const today = dayOfYear(date.getMonth(), date.getDate())
  if (t.startsWith('seasonal:')) {
    const season = SEASONS[t.slice(9).trim()]
    return season ? (inside(today, { from: season[0], to: season[1] }) ? 'open' : 'closed') : 'unknown'
  }
  // Years or Easter in the text: the simple reading below would be a guess.
  if (/easter|20\d\d/.test(t)) return 'unknown'

  let verdict: Open = 'unknown'
  let sawSeason = false // months when it is open
  let sawPause = false // months when it is closed
  let sawPlain = false // hours that hold all year
  for (const rule of t.split(/;|\|\|/)) {
    const list = ranges(rule)
    const off = /\b(off|closed)\b/.test(rule)
    if (!list.length) {
      if (!off && /\d:\d\d|\b(mo|tu|we|th|fr|sa|su)\b|24\/7/.test(rule)) sawPlain = true
      continue
    }
    if (off) sawPause = true
    else sawSeason = true
    if (list.some((r) => inside(today, r))) verdict = off ? 'closed' : 'open'
  }
  if (verdict !== 'unknown') return verdict
  if (sawPlain) return 'open'
  if (sawSeason) return 'closed'
  return sawPause ? 'open' : 'unknown'
}

/** "Apr-Oct" becomes "April to October"; anything complicated stays as it is. */
export function readableHours(text: string): string {
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const simple = text.trim().match(/^([A-Z][a-z]{2})(?: 0?(\d{1,2}))?\s*-\s*([A-Z][a-z]{2})(?: 0?(\d{1,2}))?(?:\s*:?\s*(?:00:00-24:00|24\/7))?$/)
  if (text.trim() === '24/7') return 'Open all year, day and night'
  if (!simple) return text
  const a = MONTHS.indexOf(simple[1].toLowerCase())
  const b = MONTHS.indexOf(simple[3].toLowerCase())
  if (a < 0 || b < 0) return text
  return `${simple[2] ? simple[2] + ' ' : ''}${names[a]} to ${simple[4] ? simple[4] + ' ' : ''}${names[b]}`
}

/** "48 hours", "3 days", "1 night" -> hours. */
export function parseStay(text: string | undefined): number | null {
  if (!text) return null
  const m = text.toLowerCase().match(/^(?:max\.?\s*)?(\d+(?:\.\d+)?)\s*(min|minutes|h|hr|hrs|hour|hours|stunden|d|day|days|night|nights|week|weeks|month|months)\b/)
  if (!m) return null
  const n = Number(m[1])
  const unit = m[2]
  if (unit.startsWith('min')) return n / 60
  if (unit.startsWith('h') || unit.startsWith('stu')) return n
  if (unit.startsWith('d') || unit.startsWith('n')) return n * 24
  if (unit.startsWith('w')) return n * 168
  return n * 720
}
