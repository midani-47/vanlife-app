/** Which places are shown, and what the small plate under a sign says. */
import { fact, type ServiceKind, type SleepKind, type Spot } from './spots'
import { fit, type Van } from './van'

export type Filters = {
  fits: boolean
  free: boolean
  open: boolean
  needs: ('water' | 'dump' | 'power' | 'toilets' | 'shower')[]
  kinds: SleepKind[]
  services: ServiceKind[]
  bridges: boolean
}

export const START_FILTERS: Filters = {
  fits: true, free: false, open: false, needs: [], kinds: ['stopover', 'campsite', 'parking', 'rest_area'], services: [], bridges: true,
}

export function matches(s: Spot, f: Filters, van: Van, now: Date): boolean {
  if (!f.kinds.includes(s.kind)) return false
  const fits = fit(van, s, now)
  if (f.fits && fits.ok === false) return false
  if (f.open && fits.open === 'closed') return false
  if (f.free && fact(s, 'fee') !== false) return false
  return f.needs.every((n) => fact(s, n) === true)
}

const CURRENCY = '€|£|\\$|euros?|eur|gbp|chf|dkk|sek|nok|isk|pln|czk|huf|ron|bgn|rsd|bam|mkd|try|mad|uah|byn|usd|cad|aud|nzd'
/** "12 EUR/24h", "DKK 150", "£20" or "10 - 15 €": currency, number, second number, currency. */
const PRICE = new RegExp(`^(?:(${CURRENCY})\\s*)?(\\d+(?:[.,]\\d+)?)(\\s*(?:${CURRENCY})?\\s*(?:-|\u2013|to|bis)\\s*(?:${CURRENCY})?\\s*\\d+(?:[.,]\\d+)?)?(?:\\s*(${CURRENCY})(?![a-z]))?`, 'i')

/** "free", a price, or nothing if nobody has written it down in a clear way. */
export function plateText(s: Spot): string {
  if (fact(s, 'fee') === false) return 'free'
  const [, before, sum, range, after] = s.charge?.match(PRICE) ?? []
  const unit = (before ?? after ?? '').toUpperCase().replace(/^EUR.*/, '€').replace('GBP', '£').replace('USD', '$')
  if (!unit || Number(sum.replace(',', '.')) === 0) return ''
  return (range ? 'from ' : '') + (unit === '£' || unit === '$' ? unit + sum : `${sum} ${unit}`)
}

/** All that somebody wrote about the price, for example "12 €/24h, electricity 3 €". */
export const priceNote = (s: Spot) => (s.charge ?? '').replace(/(\d)\s*(?:euros?|eur)\b/gi, '$1 €')
