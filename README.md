# Vanlife

**Where can I sleep tonight, and how long can I stay?**

A free web app for people who travel in a campervan or motorhome. No account, no advertising, no tracking, and it works without a connection.

**Open it: <https://midani-47.github.io/vanlife-app/>**

![Four phone screens: places near Lake Garda with prices, how long the battery and tanks last at one of them, a trip from Salzburg to Rovinj, and the rules map of Europe](docs/phone.webp)

## What it does

- **Map.** About 35,000 motorhome stopovers and 146,000 campsites worldwide, plus rest areas, water, dump stations, toilets, showers, laundries and LPG. Places that are too low, too short or too weak for your van are left out, and bridges it does not fit under are marked.
- **How long can I stay?** For every place the app plays your van forward hour by hour with the local forecast: the sun charges the battery, the fridge and the heater drain it, the water moves from one tank into the other. It names the day on which the first thing runs out, and what helps.
- **Tonight.** Temperature, rain, gusts and where the sun comes up, with a warning before frost, storm or mud.
- **Trip.** Routes for the height of your van, arrivals in local time compared with the sunset, places to break long drives, tolls and vignettes of the countries on the way, fuel cost, and where to empty and fill the tanks. Trips are shared as a link or saved as GPX.
- **Rules.** Sleeping in a van outside campsites in 37 European countries, each with its sources and the sentence that decides. Thin sources are marked.
- **Van.** Battery, solar, water, heating and weight of your own van, a cable and fuse calculator, and checklists.
- **Journal.** Nights, words and photos. A photo that knows where it was taken fills in the place. A trip becomes one web page with a map of the route, to send to friends or to put on a website. The exact spots stay out of it.
- **Offline.** Save an area with its map, places and low bridges before you leave the network.

![The trip planner on a desktop at night](docs/desktop.webp)

## How it works

The app is a static website. There is no server of its own: everything you enter stays in your browser, and shared trips travel inside the link.

Two small Python programs look after the places. The first collects all of them from OpenStreetMap and cuts the world into almost 6,000 small files. The second runs on GitHub every week, reads what has changed in OpenStreetMap since the last time and publishes the result next to the app. A phone loads only the squares it looks at.

| Free service | Used for | What to keep in mind |
| --- | --- | --- |
| [OpenFreeMap](https://openfreemap.org) | map tiles | offline areas stay below 3,000 tiles and 50 MB, started by the user |
| [Photon](https://photon.komoot.io) | search | no guaranteed availability |
| [Open-Meteo](https://open-meteo.com) | forecast | free for non-commercial use |
| [Valhalla by FOSSGIS](https://valhalla1.openstreetmap.de) | routes | one request per second, reachable contact address on the website |
| [OpenStreetMap change files](https://planet.openstreetmap.org/replication/day/) | weekly update of the places | one file a day, 80 to 150 MB, read on the machines of GitHub |
| [QLever](https://qlever.dev) | collecting all places | limited query time per hour, the program waits when asked; does not answer the machines of GitHub |

All addresses are in [`public/config.json`](public/config.json), so a service can be replaced without touching the code.

## Run it on your computer

You need Node.js 22 or newer and Python 3.10 or newer.

```sh
npm install

# the place data of the last weekly update (about 25 MB)
mkdir -p public/data
curl -L https://github.com/midani-47/vanlife-app/releases/download/data/data.tar.gz | tar -xz -C public/data

npm run dev
```

## Keep the places fresh

The update runs by itself every Tuesday. Two things need a person now and then:

- **Collect everything again every few months.** A change file names the corners of an area or a road, but not where they are, unless they were changed on the same day. About eight places a day are left out for that reason, height limits among them. A full collection finds them. It has to run on your own computer and takes between a quarter of an hour and two hours, depending on how long the free database makes it wait:

  ```sh
  npm run data           # collects everything, then adds the changes of the last days
  npm run data:publish   # puts it online, needs GitHub's command line program gh
  ```

- **Switch the update on again if GitHub paused it.** GitHub does that after 60 days without a change in the repository: *Actions, Place data, Enable workflow*. The next update catches up on everything it missed.

## Tests

```sh
npm test            # calculations, texts, countries, trip planning
npm run test:data   # the Python programs for the places
npm run build
npm run test:e2e    # clicks through the built app in Google Chrome, with small stand-ins for all outside services

npx playwright-core install webkit
npm run test:e2e -- webkit   # the same clicks in the engine of Safari
```

GitHub runs all of them on every push. The main branch is published only if they pass.

## Publish your own copy

1. Fork the repository.
2. In *Actions* start **Place data**. It takes over the places from here, brings them up to date and stores them as the release `data`. Then it starts the publishing, which writes the finished site to the branch `gh-pages`. From then on it runs by itself every Tuesday.
3. In *Settings, Pages* choose *Deploy from a branch* and the branch `gh-pages`.
4. Fill in [`public/config.json`](public/config.json): your repository and a contact address. The public route server asks for one that is easy to find. As long as `contactEmail` is empty, the site asks search engines not to list it.

## Where to find what

| Folder | Content |
| --- | --- |
| `src/lib` | calculations and requests, without any interface: `stay.ts` (how long can I stay), `trip.ts`, `van.ts`, `weather.ts`, `route.ts`, `offline.ts`, `story.ts` (the page for friends) |
| `src/data` | the rules of the countries, borders, checklists |
| `src/map` | the map, its style and the painted road signs |
| `src/ui` | the screens |
| `src/state` | what is stored on the device, and the address of each screen |
| `src/sw.js` | the service worker that makes the app work offline |
| `pipeline` | the Python programs for the place data, standard library only: `build_spots.py` (collect everything), `update_spots.py` (what changed), `publish.py` (put it online) |
| `scripts` | makes the borders and the icons, only needed when they change |

## What it cannot promise

- Volunteers write the data. Some of it is old, wrong or missing, height limits above all. The sign on the spot decides.
- The country rules were read in December 2026 and are a summary, not legal advice. They cover Europe; the places cover the world.
- The answer to "how long can I stay" is a calculation with typical consumption. Real vans differ, so enter your own numbers.
- The data lives in one browser on one device. Save a copy now and then under *More*.

## Sources and licences

- Places, services, height limits and maps: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The files in the release `data` are a derived database under the same licence.
- Map tiles: [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://openmaptiles.org). Hills: [Mapzen terrain tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Weather: [Open-Meteo](https://open-meteo.com), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Borders: [Natural Earth](https://www.naturalearthdata.com), public domain. Letters: Barlow, SIL Open Font License. Icons: [Lucide](https://lucide.dev), ISC.
- No licence has been chosen for the source code yet, so all rights are reserved for now.
