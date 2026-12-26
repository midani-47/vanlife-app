import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow/latin-ext-400.css'
import '@fontsource/barlow/latin-ext-500.css'
import '@fontsource/barlow/latin-ext-600.css'
import '@fontsource/barlow/latin-ext-700.css'
import '@fontsource/barlow-semi-condensed/latin-600.css'
import '@fontsource/barlow-semi-condensed/latin-700.css'
import '@fontsource/barlow-semi-condensed/latin-ext-600.css'
import '@fontsource/barlow-semi-condensed/latin-ext-700.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { loadConfig } from './config'
import { firstMap } from './map/map'
import { loadSaved, toast } from './state/store'
import { App } from './ui/App'

await Promise.all([loadConfig(), loadSaved()])
createRoot(document.getElementById('root')!).render(<App />)

/** The service worker lets the app open without a connection. */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // On a weak connection the first map is more urgent than the copy for later.
  await Promise.race([firstMap, new Promise((done) => setTimeout(done, 20_000))])
  // Some private windows refuse this; then the app simply needs a connection.
  const registration = await navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  // The browser looks for a new version as soon as the page opens, so it may have found one already.
  const offer = (worker: ServiceWorker) => toast('A new version is ready.', { label: 'Use it', run: () => worker.postMessage('use-now') })
  const watch = (worker: ServiceWorker | null | undefined) => {
    if (!worker || !navigator.serviceWorker.controller) return // the first visit, there is no old version
    if (worker.state === 'installed') return offer(worker)
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') offer(worker)
    })
  }
  watch(registration?.waiting)
  watch(registration?.installing)
  registration?.addEventListener('updatefound', () => watch(registration.installing))
  // The first worker takes over quietly. Every later one brings a new version, so the page starts again.
  let hadOne = Boolean(navigator.serviceWorker.controller)
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadOne && !reloading) {
      reloading = true
      location.reload()
    }
    hadOne = true
  })
}
