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
  const offer = (worker: ServiceWorker | null) => {
    if (!worker || !navigator.serviceWorker.controller) return
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed')
        toast('A new version is ready.', { label: 'Use it', run: () => worker.postMessage('use-now') })
    })
  }
  registration?.addEventListener('updatefound', () => offer(registration.installing))
  let reloading = false
  const hadOne = Boolean(navigator.serviceWorker.controller)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadOne || reloading) return
    reloading = true
    location.reload()
  })
}
