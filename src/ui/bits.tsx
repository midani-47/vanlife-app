/** Small controls that every screen uses. */
import { ArrowLeft, ChevronDown, LoaderCircle } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { back } from '../state/nav'

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="chip" aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  )
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="switch">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

/** A heading that can be edited. It grows with its text, so a long one can be read on a phone too. */
export function TitleField({ value, label, hint, max, onChange }: { value: string; label: string; hint?: string; max: number; onChange: (text: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const t = box.current!
    const grow = () => {
      t.style.height = '0'
      t.style.height = `${t.scrollHeight + 2}px`
    }
    grow()
    addEventListener('resize', grow)
    return () => removeEventListener('resize', grow)
  }, [value])
  return (
    <textarea
      ref={box} className="title-input" rows={1} value={value} maxLength={max} aria-label={label} placeholder={hint}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        e.preventDefault() // a title has one line; Enter means done
        e.currentTarget.blur()
      }}
    />
  )
}

/** A number with its unit. Half-typed numbers are kept until they make sense. */
export function NumberField({ label, unit, value, onChange, min = 0, max = 99999, step = 1, hint }: {
  label: string
  unit: string
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
  hint?: string
}) {
  const id = useId()
  const [text, setText] = useState(String(value))
  useEffect(() => setText((t) => (Number(t.replace(',', '.')) === value ? t : String(value))), [value])
  const commit = (raw: string) => {
    setText(raw)
    const n = Number(raw.replace(',', '.'))
    if (raw.trim() && Number.isFinite(n) && n >= min && n <= max) onChange(n)
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="input-unit">
        <input
          id={id} inputMode="decimal" value={text} step={step}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => setText(String(value))}
          aria-describedby={hint ? id + 'h' : undefined}
        />
        <span aria-hidden="true">{unit}</span>
      </span>
      {hint && <small id={id + 'h'}>{hint}</small>}
    </div>
  )
}

export function Slider({ label, value, onChange, text, min = 0, max = 1, step = 0.05 }: {
  label: string
  value: number
  onChange: (v: number) => void
  text: string
  min?: number
  max?: number
  step?: number
}) {
  const id = useId()
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{text}</output>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={text}
        style={{ '--at': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  )
}

export function Section({ title, note, open = false, children }: { title: string; note?: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details className="section" open={open}>
      <summary>
        <span>{title}</span>
        {note && <small>{note}</small>}
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      <div className="section-body">{children}</div>
    </details>
  )
}

export function BackRow({ to = '#/', children }: { to?: string; children?: ReactNode }) {
  return (
    <div className="back-row">
      <button type="button" className="icon-button" onClick={() => back(to)} aria-label="Back">
        <ArrowLeft size={22} />
      </button>
      {children}
    </div>
  )
}

export const Waiting = ({ children }: { children: ReactNode }) => (
  <p className="waiting" role="status">
    <LoaderCircle size={18} className="spin" aria-hidden="true" /> {children}
  </p>
)

export const Problem = ({ children, again }: { children: ReactNode; again?: () => void }) => (
  <p className="problem" role="alert">
    {children}
    {again && (
      <button type="button" className="text-button" onClick={again}>
        Try again
      </button>
    )}
  </p>
)

/** Runs a loader when its key changes and keeps the last answer while the next one is on its way. */
export function useLoad<T>(key: string | null, load: () => Promise<T>): { data: T | null; error: string; again: () => void } {
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key: '', data: null, error: '' })
  const [round, setRound] = useState(0)
  useEffect(() => {
    if (key === null) return
    let current = true
    load().then(
      (data) => current && setState({ key, data, error: '' }),
      (e: unknown) => current && setState({ key, data: null, error: e instanceof Error ? e.message : 'Something went wrong.' }),
    )
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round])
  const mine = state.key === key
  return { data: mine ? state.data : null, error: mine ? state.error : '', again: () => setRound((r) => r + 1) }
}

export function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia('(min-width: 900px)').matches)
  useEffect(() => {
    const m = matchMedia('(min-width: 900px)')
    const l = () => setWide(m.matches)
    m.addEventListener('change', l)
    return () => m.removeEventListener('change', l)
  }, [])
  return wide
}
