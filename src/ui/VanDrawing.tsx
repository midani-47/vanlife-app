/**
 * A side view of the van, drawn to scale from its real length and height.
 * All numbers are centimetres; the drawing is only flipped so that up is up.
 */
import { metres, type Van } from '../lib/van'

type Shape = Pick<Van, 'length' | 'height' | 'popTop' | 'preset'>

function outline({ length: L, height: H, preset }: Shape) {
  const low = 30
  if (preset === 'alcove') {
    // A box with the cab of a van in front and the bed above it
    const over = Math.min(L - 60, L - 96)
    return {
      body: `M0 ${low + 6} V${H - 12} Q0 ${H} 12 ${H} H${over} Q${over + 34} ${H} ${over + 40} ${H - 34} L${over + 34} 206 H${L - 128} L${L - 76} 132 L${L - 20} 108 Q${L} 102 ${L} 78 V${low + 8} Q${L} ${low} ${L - 8} ${low} H8 Q0 ${low} 0 ${low + 6}Z`,
      windows: [`M${L - 176} 200 H${L - 134} L${L - 92} 136 H${L - 176}Z`, `M70 190 h110 v-52 h-110z`, `M250 190 h80 v-52 h-80z`],
      door: `M${L - 190} ${low + 8} V200`,
    }
  }
  const small = preset === 'mini' || preset === 'bus'
  const roof = Math.min(H, small ? H : 268)
  const glassTop = small ? H - 14 : Math.min(H - 26, 212)
  const hood = small ? 112 : 124
  const nose = small ? 92 : 100
  return {
    body:
      `M0 ${low + 6} V${H - 22} Q2 ${H} 26 ${H} H${L - (small ? 215 : 205)} ` +
      `C${L - 176} ${roof} ${L - 158} ${glassTop + 14} ${L - 146} ${glassTop} L${L - 78} ${hood} L${L - 18} ${nose} Q${L} ${nose - 6} ${L} ${nose - 32} V${low + 8} Q${L} ${low} ${L - 8} ${low} H8 Q0 ${low} 0 ${low + 6}Z`,
    windows: [
      `M${L - 196} ${glassTop - 10} H${L - 154} L${L - 96} ${hood + 6} H${L - 196}Z`,
      small ? `M36 ${H - 24} h${L - 262} v-44 h-${L - 262}z` : `M${Math.round(L * 0.2)} 196 h84 v-48 h-84z`,
    ],
    door: `M${L - 208} ${low + 8} V${glassTop + 2}`,
  }
}

export function VanDrawing({ van, scale, labels = false }: { van: Shape; scale: number; labels?: boolean }) {
  const { length: L, height: H, popTop } = van
  const { body, windows, door } = outline(van)
  const raised = popTop && labels ? 95 : 0
  const m = labels ? { l: 74, r: 16, t: 18 + raised, b: 52 } : { l: 4, r: 4, t: 4, b: 4 }
  const w = L + m.l + m.r
  const h = H + m.t + m.b
  const wheels = [Math.max(78, L * 0.17), L - (van.preset === 'mini' || van.preset === 'bus' ? 82 : 94)]
  return (
    <svg className="van" width={w * scale} height={h * scale} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Van from the side, ${metres(L)} long and ${metres(H)} high`}>
      <g transform={`translate(${m.l} ${m.t + H}) scale(1 -1)`}>
        {raised > 0 && <path d={`M${L - 218} ${H - 3} L46 ${H + raised} H${L - 260} L${L - 214} ${H - 3}Z`} className="van-tent" />}
        <path d={body} className="van-body" />
        <path d={door} className="van-line" />
        <path d={`M${L * 0.42} 38 V${Math.min(H - 40, 190)} M${L * 0.42} 118 h14`} className="van-line" />
        {windows.map((d) => <path key={d} d={d} className="van-glass" />)}
        {wheels.map((x) => (
          <g key={x}>
            <circle cx={x} cy="34" r="42" className="van-arch" />
            <circle cx={x} cy="34" r="34" className="van-tyre" />
            <circle cx={x} cy="34" r="17" className="van-rim" />
          </g>
        ))}
        <path d={`M${L - 7} 82 h7 M0 92 h6 v26 h-6`} className="van-lamp" />
        <path d={`M-14 0 H${L + 14}`} className="van-ground" />
      </g>
      {labels && (
        <g className="van-size">
          <path d={`M${m.l} ${m.t + H + 12} v20 M${m.l + L} ${m.t + H + 12} v20 M${m.l} ${m.t + H + 22} h${L}`} />
          <path d={`M${m.l - 12} ${m.t} h-20 M${m.l - 12} ${m.t + H} h-20 M${m.l - 22} ${m.t} v${H}`} />
          <text x={m.l + L / 2} y={m.t + H + 47} textAnchor="middle">{metres(L)}</text>
          <text transform={`translate(${m.l - 34} ${m.t + H / 2}) rotate(-90)`} textAnchor="middle">{metres(H)}</text>
        </g>
      )}
    </svg>
  )
}
