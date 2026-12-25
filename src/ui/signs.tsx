/** Road signs as interface elements. The shapes carry meaning, as on the road. */
import type { ReactNode } from 'react'
import { STATUS_WORDS, type Country, type Status } from '../lib/countries'
import type { ServiceKind, SleepKind } from '../lib/spots'
import { PICTURES, SIGN } from '../map/pictograms'

/** Blue with a white picture: a place to stay. Crossed out: your van does not fit. */
export function SpotSign({ kind, size = 40, no = false }: { kind: SleepKind; size?: number; no?: boolean }) {
  return (
    <svg className="sign" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" rx="6.500" fill={no ? '#f4f5f6' : SIGN.blue} stroke="none" />
      <rect x="1.600" y="1.600" width="32.800" height="32.800" rx="5.200" fill="none" stroke={no ? '#b9bec3' : '#fff'} strokeWidth="1.300" />
      <path d={PICTURES[kind]} transform="translate(6 6)" fill={no ? '#8b9197' : '#fff'} fillRule="evenodd" />
      {no && <path d="M7 29 29 7" stroke={SIGN.red} strokeWidth="3" strokeLinecap="round" />}
    </svg>
  )
}

/** Blue frame with a black picture on white: something you need. */
export function NeedSign({ kind, size = 32 }: { kind: ServiceKind; size?: number }) {
  return (
    <svg className="sign" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" rx="6.500" fill={SIGN.blue} />
      <rect x="4" y="4" width="28" height="28" rx="2.500" fill="#fff" />
      <path d={PICTURES[kind]} transform="translate(7.200 7.200) scale(.9)" fill={SIGN.black} fillRule="evenodd" />
    </svg>
  )
}

/** Red ring with the height written inside. */
export function HeightSign({ cm, size = 44 }: { cm: number; size?: number }) {
  const text = (cm / 100).toFixed(cm % 10 ? 2 : 1)
  return (
    <svg className="sign" width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={`Height ${text} metres`}>
      <circle cx="24" cy="24" r="23.500" fill={SIGN.red} />
      <circle cx="24" cy="24" r="17.500" fill="#fff" />
      <path d="M24 15.500 20 9.800h8zM24 32.500l-4 5.700h8z" fill={SIGN.black} />
      <text x="24" y="28.600" textAnchor="middle" fontSize={cm % 10 ? 11.8 : 13} fontWeight="700" fill={SIGN.black} fontFamily="Barlow Semi Condensed, sans-serif">
        {text}m
      </text>
    </svg>
  )
}

/** Yellow with a black line: the name of a place. */
export function TownSign({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`town ${className}`}>{children}</span>
}

const STARS = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI) / 6
  return [18 + 12 * Math.sin(a), 18 - 12 * Math.cos(a)] as const
})
const star = (cx: number, cy: number, r = 2.5) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5
    const d = i % 2 ? r * 0.4 : r
    return `${(cx + d * Math.sin(a)).toFixed(2)},${(cy - d * Math.cos(a)).toFixed(2)}`
  }).join(' ')

/** The sign at the border, with the country's own name for itself. */
export function BorderSign({ country }: { country: Country }) {
  return (
    <div className="border-sign">
      {country.eu && (
        <svg width="54" height="54" viewBox="0 0 36 36" aria-hidden="true">
          {STARS.map(([x, y], i) => (
            <polygon key={i} points={star(x, y)} fill="#ffd617" />
          ))}
        </svg>
      )}
      <span translate="no">{country.native}</span>
    </div>
  )
}

/**
 * Four signs with four different shapes, so that nobody has to tell green from
 * red: parking with a bed, a clock, the warning triangle, the red ring.
 */
export function StatusSign({ status, size = 30 }: { status: Status; size?: number }) {
  const label = STATUS_WORDS[status].short
  return (
    <svg className="sign" width={size} height={size} viewBox="0 0 36 36" role="img" aria-label={label}>
      {status === 'ok' && (
        <>
          <rect x="1" y="1" width="34" height="34" rx="6" fill={SIGN.green} />
          <path d="M9 18.500 15.500 25 27.500 12" fill="none" stroke="#fff" strokeWidth="4.200" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {status === 'rest' && (
        <>
          <rect x="1" y="1" width="34" height="34" rx="6" fill={SIGN.blue} />
          <circle cx="18" cy="18" r="11" fill="#fff" />
          <path d="M18 11v7.500l5 3" fill="none" stroke={SIGN.black} strokeWidth="2.600" strokeLinecap="round" />
        </>
      )}
      {status === 'local' && (
        <>
          <path d="M18 3.500 34 32H2z" fill="#fff" stroke={SIGN.red} strokeWidth="4" strokeLinejoin="round" />
          <path d="M18 13v9" stroke={SIGN.black} strokeWidth="3.200" strokeLinecap="round" />
          <circle cx="18" cy="26.800" r="1.900" fill={SIGN.black} />
        </>
      )}
      {status === 'no' && (
        <>
          <circle cx="18" cy="18" r="17" fill={SIGN.red} />
          <circle cx="18" cy="18" r="12" fill="#fff" />
          <path d={PICTURES.stopover} transform="translate(9.600 9.800) scale(.7)" fill={SIGN.black} fillRule="evenodd" />
          <path d="M9.500 9.500 26.500 26.500" stroke={SIGN.red} strokeWidth="3.200" />
        </>
      )}
    </svg>
  )
}
