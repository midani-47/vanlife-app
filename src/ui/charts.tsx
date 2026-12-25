/** One line chart, drawn by hand: thin line, quiet grid, a cursor that reads the values. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

export type Dot = { t: number; v: number }

type Props = {
  /** What the chart shows, for people who cannot see it. */
  title: string
  points: Dot[]
  low: number
  high: number
  ticks: number[]
  format: (v: number) => string
  /** Labels under the chart. */
  times: { t: number; text: string }[]
  readTime: (t: number) => string
  height?: number
  area?: boolean
  /** A dashed line with a name, such as the battery reserve or 0 °C. */
  limit?: { v: number; text: string }
  /** The one point that gets a written label. */
  mark?: Dot
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(340)
  useEffect(() => {
    if (!ref.current) return
    const o = new ResizeObserver(([e]) => setWidth(Math.max(220, e.contentRect.width)))
    o.observe(ref.current)
    return () => o.disconnect()
  }, [])
  return [ref, width] as const
}

export function LineChart({ title, points, low, high, ticks, format, times, readTime, height = 150, area, limit, mark }: Props) {
  const [ref, width] = useWidth()
  const [at, setAt] = useState<number | null>(null)
  const id = useId()
  const pad = { l: 40, r: 10, t: 20, b: 24 }
  const t0 = points[0].t
  const t1 = points[points.length - 1].t
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (width - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - (v - low) / (high - low || 1)) * (height - pad.t - pad.b)
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')

  const nearest = (px: number) => {
    const t = t0 + ((px - pad.l) / (width - pad.l - pad.r)) * (t1 - t0)
    return points.reduce((best, p, i) => (Math.abs(p.t - t) < Math.abs(points[best].t - t) ? i : best), 0)
  }
  const move = (e: PointerEvent<SVGSVGElement>) => setAt(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))
  const key = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    setAt((i) => Math.min(points.length - 1, Math.max(0, (i ?? 0) + step)))
  }
  const dot = at === null ? null : points[Math.min(at, points.length - 1)]
  const markLeft = mark && x(mark.t) > width - 90
  return (
    <div className="chart" ref={ref}>
      <svg
        width={width} height={height} role="img" aria-labelledby={id} tabIndex={0}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAt(0)}
      >
        <title id={id}>{title}</title>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} className="grid" />
            <text x={pad.l - 7} y={y(v) + 4} textAnchor="end">{format(v)}</text>
          </g>
        ))}
        {times.map((m) => (
          <text key={m.t} x={x(m.t)} y={height - 6} textAnchor={x(m.t) > width - 30 ? 'end' : x(m.t) < pad.l + 12 ? 'start' : 'middle'}>{m.text}</text>
        ))}
        {area && <path d={`${path}L${x(t1).toFixed(1)} ${y(low)}L${x(t0).toFixed(1)} ${y(low)}Z`} className="area" />}
        {limit && limit.v >= low && limit.v <= high && (
          <g className="limit">
            <line x1={pad.l} x2={width - pad.r} y1={y(limit.v)} y2={y(limit.v)} />
            <text x={width - pad.r} y={y(limit.v) - 5} textAnchor="end">{limit.text}</text>
          </g>
        )}
        <path d={path} className="line" />
        {mark && !dot && (
          <g className="mark">
            <circle cx={x(mark.t)} cy={y(mark.v)} r="4.500" />
            <text x={x(mark.t) + (markLeft ? -8 : 8)} y={y(mark.v) - 8} textAnchor={markLeft ? 'end' : 'start'}>{format(mark.v)}</text>
          </g>
        )}
        {dot && (
          <g className="cursor">
            <line x1={x(dot.t)} x2={x(dot.t)} y1={pad.t - 4} y2={height - pad.b} />
            <circle cx={x(dot.t)} cy={y(dot.v)} r="4.500" />
          </g>
        )}
      </svg>
      {dot && (
        <div className="tooltip" style={{ left: Math.min(width - 122, Math.max(0, x(dot.t) - 60)) }} role="status">
          <strong>{format(dot.v)}</strong> {readTime(dot.t)}
        </div>
      )}
    </div>
  )
}

/** Round axis marks: 0, 5, 10 and so on. */
export function niceTicks(low: number, high: number, wanted = 3): number[] {
  const raw = (high - low) / wanted
  const power = 10 ** Math.floor(Math.log10(raw || 1))
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power
  const out: number[] = []
  for (let v = Math.ceil(low / step) * step; v <= high + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000)
  return out
}
