/**
 * The map library. It is larger than the rest of the app together, so it has a
 * file of its own that loads after the first words are on the screen.
 */
import { setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

setWorkerUrl(workerUrl)

export { AttributionControl, Map } from 'maplibre-gl'
