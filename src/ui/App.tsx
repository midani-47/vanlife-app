/** Puts the map, the panel and the tabs together. */
import { BookOpen, Ellipsis, Map as MapIcon, Minus, Plus, Route, Scale, Van as VanIcon, WifiOff } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { startFeeds } from '../map/feeds'
import { flyTo, resizeMap, setLook, setPadding, startMap, zoomBy, type Hit } from '../map/map'
import { SERVICE_WORDS, type ServiceKind } from '../lib/spots'
import type { Theme } from '../map/style'
import { go, link, screenNow, useScreen, type Screen } from '../state/nav'
import { live, saved, toast, useLive, useSaved } from '../state/store'
import { useWide } from './bits'
import { Explore } from './Explore'
import { JournalScreen } from './Journal'
import { About, MoreScreen } from './More'
import { Net } from './Net'
import { PlaceSheet } from './Place'
import { RulesScreen } from './Rules'
import { LocateButton, TownSearch } from './Search'
import { SharedTrip, TripScreen } from './Trip'
import { VanScreen } from './Van'

function useTheme(): Theme {
  const wish = useSaved((s) => s.theme)
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)')
    const l = () => setDark(m.matches)
    m.addEventListener('change', l)
    return () => m.removeEventListener('change', l)
  }, [])
  return wish === 'auto' ? (dark ? 'night' : 'day') : wish
}

function onHit(h: Hit) {
  const p = h.properties
  if (h.layer === 'spots') return go(link.place(String(p.id), h.at))
  if (h.layer === 'needs') return go(link.point(h.at, String(p.name || SERVICE_WORDS[p.kind as ServiceKind])))
  if (h.layer === 'bridges') return toast(`${p.kind === 'bar' ? 'Height bar' : p.kind === 'tunnel' ? 'Tunnel' : 'Height limit'}: ${p.label} m. Your van is ${(saved.get().van.height / 100).toFixed(2)} m high.`)
  if (h.layer === 'density') return flyTo(h.at, 8)
  if (h.layer.startsWith('rule')) return go(link.rules(String(p.cc)))
}

function MapBox({ theme }: { theme: Theme }) {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'ready' | 'blind' | 'missing'>('ready')
  const hills = useSaved((s) => s.hills)
  useEffect(() => setLook(theme, hills), [theme, hills])
  useEffect(() => {
    const stop = startFeeds()
    const map = startMap(box.current!, {
      hit: onHit,
      empty: () => {
        if (screenNow().at === 'map' || screenNow().at === 'rules') live.set({ sheet: 'low' })
      },
      hold: (p) => {
        live.set({ sheet: 'mid' })
        go(link.point(p))
      },
    })
    void map.then(setState)
    return stop
  }, [])
  return (
    <div className="map">
      <div ref={box} className="map-inner" />
      {state === 'blind' && <p className="map-off">This browser cannot draw the map (WebGL is switched off). Lists, trips and your van still work.</p>}
      {state === 'missing' && <p className="map-off">The map did not load. <button type="button" className="text-button" onClick={() => location.reload()}>Try again</button></p>}
    </div>
  )
}

const TABS: [Screen['at'][], string, string, typeof MapIcon][] = [
  [['map', 'place', 'point'], link.map, 'Map', MapIcon],
  [['trip', 'shared'], link.trip, 'Trip', Route],
  [['van'], link.van(), 'Van', VanIcon],
  [['rules'], link.rules(), 'Rules', Scale],
  [['journal'], link.journal(), 'Journal', BookOpen],
  [['more'], link.more(), 'More', Ellipsis],
]

function Tabs({ at }: { at: Screen['at'] }) {
  return (
    <nav className="tabs" aria-label="Main">
      {TABS.map(([screens, href, label, Icon]) => (
        <a key={label} href={href} aria-current={screens.includes(at) ? 'page' : undefined}>
          <Icon size={23} aria-hidden="true" />
          {label}
        </a>
      ))}
    </nav>
  )
}

/** The panel of the phone: slides over the map and stops at three heights. */
function Sheet({ children, id, top }: { children: ReactNode; id: string; top: number }) {
  const at = useLive((l) => l.sheet)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; from: number; last: number; speed: number; time: number } | null>(null)
  const heights = () => {
    const all = innerHeight - 62
    return { low: Math.min(190, all * 0.3), mid: Math.round(all * 0.56), top: all - 12 }
  }
  // Before the other effects, so that a screen that moves the map knows what is covered.
  useLayoutEffect(() => {
    const apply = () => {
      const h = heights()[at]
      const covered = (at === 'top' ? heights().mid : h) + 62
      ref.current?.style.setProperty('--sheet', `${h}px`)
      document.documentElement.style.setProperty('--covered', `${covered}px`)
      setPadding({ top, bottom: covered })
    }
    apply()
    addEventListener('resize', apply)
    return () => removeEventListener('resize', apply)
  }, [at, top])
  useEffect(() => {
    ref.current?.querySelector('.sheet-body')?.scrollTo(0, 0)
  }, [id])

  const down = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { y: e.clientY, from: heights()[live.get().sheet], last: e.clientY, speed: 0, time: e.timeStamp }
    e.currentTarget.setPointerCapture(e.pointerId)
    ref.current?.classList.add('dragging')
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    d.speed = (e.clientY - d.last) / Math.max(1, e.timeStamp - d.time)
    d.last = e.clientY
    d.time = e.timeStamp
    ref.current?.style.setProperty('--sheet', `${Math.min(heights().top, Math.max(90, d.from + d.y - e.clientY))}px`)
  }
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    ref.current?.classList.remove('dragging')
    if (!d) return
    const h = heights()
    const moved = d.y - e.clientY
    const now = live.get().sheet
    let next: 'low' | 'mid' | 'top'
    if (Math.abs(moved) < 6) next = now === 'mid' ? 'top' : 'mid' // a tap on the handle
    else {
      const aim = d.from + moved - d.speed * 220
      next = (['low', 'mid', 'top'] as const).reduce((a, b) => (Math.abs(h[b] - aim) < Math.abs(h[a] - aim) ? b : a))
    }
    ref.current?.style.setProperty('--sheet', `${h[next]}px`)
    live.set({ sheet: next })
  }
  return (
    <main className="sheet" ref={ref}>
      <div
        className="grip" role="slider" tabIndex={0} aria-label="Height of the panel" aria-valuemin={0} aria-valuemax={2} aria-valuenow={['low', 'mid', 'top'].indexOf(at)} aria-valuetext={at}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onKeyDown={(e) => {
          const order = ['low', 'mid', 'top'] as const
          const step = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
          if (!step) return
          e.preventDefault()
          live.set({ sheet: order[Math.min(2, Math.max(0, order.indexOf(at) + step))] })
        }}
      />
      <div className="sheet-body">{children}</div>
    </main>
  )
}

function Content({ screen }: { screen: Screen }) {
  switch (screen.at) {
    case 'place':
      return <PlaceSheet key={screen.id} id={screen.id} at={{ lat: screen.lat, lon: screen.lon }} name="" />
    case 'point':
      return <PlaceSheet key={`${screen.lat},${screen.lon}`} id={null} at={{ lat: screen.lat, lon: screen.lon }} name={screen.name} />
    case 'trip':
      return <TripScreen />
    case 'shared':
      return <SharedTrip data={screen.data} />
    case 'van':
      return <VanScreen />
    case 'rules':
      return <RulesScreen cc={screen.cc} />
    case 'journal':
      return <JournalScreen id={screen.id} />
    case 'more':
      return screen.part === 'about' ? <About /> : <MoreScreen />
    default:
      return <Explore />
  }
}

function Toast() {
  const t = useLive((l) => l.toast)
  return (
    <div className="toasts" aria-live="polite">
      {t && (
        <p className="toast">
          {t.text}
          {t.action && (
            <button type="button" onClick={() => { t.action!.run(); live.set({ toast: null }) }}>{t.action.label}</button>
          )}
        </p>
      )}
    </div>
  )
}

/** On a phone these screens slide over the map; the others fill the page. */
const OVER_MAP: Screen['at'][] = ['map', 'place', 'point', 'trip', 'shared', 'rules']

export function App() {
  const screen = useScreen()
  const wide = useWide()
  const theme = useTheme()
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'day' ? '#ffffff' : '#1d1f22')
  }, [theme])
  // Said once; after that a small flag on the map is enough, so that nothing covers the buttons.
  const online = useLive((l) => l.online)
  useEffect(() => {
    if (!online) toast('Offline. Saved areas and your data still work.')
  }, [online])
  useEffect(() => {
    if (wide) setPadding({ top: 0, bottom: 0 })
    resizeMap()
  }, [wide])
  const id = 'id' in screen ? screen.at + screen.id : 'cc' in screen ? screen.at + screen.cc : screen.at === 'point' ? `${screen.lat},${screen.lon}` : screen.at
  // A place that opens should be readable at once, but not hide the map.
  useEffect(() => {
    if (['place', 'point', 'trip', 'shared', 'rules'].includes(screen.at) && live.get().sheet === 'low') live.set({ sheet: 'mid' })
  }, [id, screen.at])
  useEffect(() => {
    document.querySelector('.panel-body, .page')?.scrollTo(0, 0)
  }, [id])

  const over = OVER_MAP.includes(screen.at)
  const content = <Net id={id}><Content screen={screen} /></Net>
  return (
    <div className={wide ? 'app wide' : 'app narrow'}>
      <section className="stage" aria-label="Map with search and buttons">
        <MapBox theme={theme} />
        {wide && (
          <div className="map-tools">
            <LocateButton />
            <button type="button" className="map-button" onClick={() => zoomBy(1)} aria-label="Zoom in"><Plus size={22} /></button>
            <button type="button" className="map-button" onClick={() => zoomBy(-1)} aria-label="Zoom out"><Minus size={22} /></button>
          </div>
        )}
        {!wide && over && screen.at !== 'rules' && <div className="top-bar"><TownSearch /><LocateButton /></div>}
        {!online && <p className="offline"><WifiOff size={16} aria-hidden="true" /> Offline</p>}
      </section>
      {wide ? (
        <div className="panel"><Tabs at={screen.at} /><main className="panel-body">{content}</main></div>
      ) : over ? (
        <Sheet id={id} top={screen.at === 'rules' ? 0 : 72}>{content}</Sheet>
      ) : (
        <main className="page">{content}</main>
      )}
      {!wide && <Tabs at={screen.at} />}
      <Toast />
    </div>
  )
}
