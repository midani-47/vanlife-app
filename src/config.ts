/**
 * What the owner of the site may want to change lives in public/config.json:
 * the contact shown on the About page and the addresses of the free services.
 * The file is read when the app starts, so a service that moves can be changed
 * without touching the code.
 */
export type Config = {
  operatorName: string
  operatorPlace: string
  contactEmail: string
  repository: string
  services: { map: string; search: string; weather: string; routing: string }
}

let current: Config = {
  operatorName: '',
  operatorPlace: '',
  contactEmail: '',
  repository: 'https://github.com/midani-47/vanlife-app',
  services: {
    map: 'https://tiles.openfreemap.org',
    search: 'https://photon.komoot.io',
    weather: 'https://api.open-meteo.com',
    routing: 'https://valhalla1.openstreetmap.de',
  },
}

export async function loadConfig(): Promise<void> {
  try {
    const answer = await fetch(new URL('config.json', document.baseURI))
    if (!answer.ok) return
    const file = (await answer.json()) as Partial<Config>
    current = { ...current, ...file, services: { ...current.services, ...file.services } }
  } catch {
    // No connection on the very first start: the values above are good enough.
  }
}

export const config = () => current
export const services = () => current.services
