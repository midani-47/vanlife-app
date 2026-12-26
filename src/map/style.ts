/**
 * The look of the map: a quiet road atlas, so that the signs on top stand out.
 * One function makes both the day and the night version. All layers live here,
 * from the bottom to the top, including the empty ones that map.ts fills.
 */
import regular from '@fontsource/barlow/files/barlow-latin-400-normal.woff2?url'
import regularExtended from '@fontsource/barlow/files/barlow-latin-ext-400-normal.woff2?url'
import bold from '@fontsource/barlow/files/barlow-latin-600-normal.woff2?url'
import boldExtended from '@fontsource/barlow/files/barlow-latin-ext-600-normal.woff2?url'
import type { ExpressionSpecification, GeoJSONSourceSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { services } from '../config'
import { borderShapes, COUNTRIES, type Status } from '../lib/countries'

export type Theme = 'day' | 'night'

/** From this zoom on there are single signs instead of dots. */
export const SIGNS_FROM = 6.8
/** From this zoom on the map marks what your van does not fit under. */
export const LIMITS_FROM = 11
/** Zoomed out further than this, dots show where many places are. */
export const DOTS_UNTIL = 7.4

const COLORS = {
  day: {
    land: '#f3f4f1', wood: '#d9e6d2', grass: '#e6eedd', farm: '#f0f1e6', sand: '#f3ecd6', ice: '#f7fbfd', rock: '#e6e5e1',
    town: '#e7e6e4', park: '#7fae76', water: '#b5d5e8', waterText: '#3f7391', building: '#dcdad6', border: '#8d8792',
    casing: '#c3c4c6', road: '#ffffff', main: '#fdeec0', motorway: '#f6d27a', mainCasing: '#cbb277', path: '#b9b2a4', rail: '#b9bcc0',
    text: '#33373b', minor: '#666c72', halo: '#ffffff', shadow: '#5d6a5f', light: '#ffffff', ferry: '#7fa8c4',
  },
  night: {
    land: '#191b1d', wood: '#1c2420', grass: '#1c211e', farm: '#1a1c1c', sand: '#25231d', ice: '#2a2f33', rock: '#212224',
    town: '#222426', park: '#3c5a40', water: '#11222e', waterText: '#6d9bb6', building: '#292b2e', border: '#7b7580',
    casing: '#0f1011', road: '#3b3f44', main: '#565149', motorway: '#85703d', mainCasing: '#121313', path: '#4b4740', rail: '#3a3d41',
    text: '#d5d9dc', minor: '#949aa1', halo: '#17191b', shadow: '#000000', light: '#3b4145', ferry: '#33566b',
  },
}

/** The rules map. Checked for colour-blind readers: the four differ in brightness as well, and each country carries its sign. */
const STATUS_COLOR: Record<Theme, Record<Status, string>> = {
  day: { ok: '#6cb88a', rest: '#3b74b8', local: '#e8a71e', no: '#a3182f' },
  night: { ok: '#4aa981', rest: '#3468b8', local: '#c48f14', no: '#b3243d' },
}
/** On the rules map only countries, water and big cities are left. */
export const NOT_WITH_RULES = /^(landcover|towns|park|hills|rivers|ferry|buildings|tunnels|paths|rail|road|border-region|name-(road|ref|river|village|town|country)|peaks|density|needs|bridges|spots)/

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:latin'], ['get', 'name_en'], ['get', 'name']]
const byZoom = (...stops: number[]): ExpressionSpecification => ['interpolate', ['exponential', 1.4], ['zoom'], ...stops] as ExpressionSpecification
const is = (field: string, ...values: string[]): ExpressionSpecification => ['match', ['get', field], values, true, false]
const all = (...x: ExpressionSpecification[]): ExpressionSpecification => ['all', ...x]
const priced: ExpressionSpecification = ['!=', ['get', 'price'], '']

// The map draws its letters itself, from the files that the app has loaded anyway. That saves 365 KB before the
// first map appears. Greek, Cyrillic and all other alphabets come from the fonts of the device.
const NORMAL = ['Barlow Regular']
const BOLD = ['Barlow SemiBold']
const LATIN = ['U+0-FF', 'U+131', 'U+152-153', 'U+2BB-2BC', 'U+2C6', 'U+2DA', 'U+2DC', 'U+2000-206F', 'U+20AC', 'U+2122']
const EXTENDED = ['U+100-2BA', 'U+2BD-2C5', 'U+2C7-2CC', 'U+1E00-1E9F', 'U+1EF2-1EFF']
const LETTERS: StyleSpecification['font-faces'] = {
  [NORMAL[0]]: [{ url: regular, 'unicode-range': LATIN }, { url: regularExtended, 'unicode-range': EXTENDED }],
  [BOLD[0]]: [{ url: bold, 'unicode-range': LATIN }, { url: boldExtended, 'unicode-range': EXTENDED }],
}

export function makeStyle(theme: Theme, hills: boolean): StyleSpecification {
  const c = COLORS[theme]
  const base = { source: 'osm' } as const

  const roads = (
    id: string, classes: string[], minzoom: number, width: ExpressionSpecification, casing: ExpressionSpecification, fill: string, edge: string,
  ): LayerSpecification[] => {
    const filter = all(is('class', ...classes), ['!=', ['get', 'brunnel'], 'tunnel'])
    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
    return [
      { id: id + '-edge', type: 'line', ...base, 'source-layer': 'transportation', minzoom, filter, layout, paint: { 'line-color': edge, 'line-width': casing } },
      { id, type: 'line', ...base, 'source-layer': 'transportation', minzoom, filter, layout, paint: { 'line-color': fill, 'line-width': width } },
    ]
  }
  const [minorEdge, minor] = roads('road-minor', ['minor', 'service', 'track'], 11.5, byZoom(11.5, 0.4, 14, 2.6, 18, 13), byZoom(11.5, 0.9, 14, 4, 18, 15.5), c.road, c.casing)
  const [middleEdge, middle] = roads('road-middle', ['secondary', 'tertiary'], 8.5, byZoom(8.5, 0.6, 12, 2.4, 14, 4.4, 18, 18), byZoom(8.5, 1.1, 12, 3.8, 14, 6, 18, 20.5), c.road, c.casing)
  const [mainEdge, main] = roads('road-main', ['trunk', 'primary'], 6.5, byZoom(6.5, 0.6, 10, 2, 14, 5.4, 18, 21), byZoom(6.5, 1, 10, 3.2, 14, 7.2, 18, 24), c.main, c.mainCasing)
  const [bigEdge, big] = roads('road-motorway', ['motorway'], 5, byZoom(5, 0.7, 9, 2.4, 14, 6.4, 18, 23), byZoom(5, 1.2, 9, 3.8, 14, 8.6, 18, 26), c.motorway, c.mainCasing)

  const layers: LayerSpecification[] = [
    { id: 'land', type: 'background', paint: { 'background-color': c.land } },
    {
      id: 'landcover', type: 'fill', ...base, 'source-layer': 'landcover',
      paint: {
        'fill-color': ['match', ['get', 'class'], 'wood', c.wood, 'grass', c.grass, 'farmland', c.farm, 'sand', c.sand, 'ice', c.ice, 'rock', c.rock, 'wetland', c.grass, c.land],
        'fill-antialias': false,
      },
    },
    { id: 'towns', type: 'fill', ...base, 'source-layer': 'landuse', filter: is('class', 'residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'retail'), paint: { 'fill-color': c.town, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 11, 1] } },
    { id: 'park', type: 'fill', ...base, 'source-layer': 'park', paint: { 'fill-color': c.park, 'fill-opacity': theme === 'day' ? 0.1 : 0.14 } },
    { id: 'park-line', type: 'line', ...base, 'source-layer': 'park', minzoom: 7, paint: { 'line-color': c.park, 'line-opacity': 0.55, 'line-width': byZoom(7, 0.7, 14, 2), 'line-dasharray': [4, 1.5] } },
    ...(hills
      ? [{
          id: 'hills', type: 'hillshade', source: 'hills', maxzoom: 15,
          paint: {
            'hillshade-method': 'igor',
            'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 5, 0.42, 10, 0.34, 14, 0.18],
            'hillshade-shadow-color': c.shadow, 'hillshade-highlight-color': c.light, 'hillshade-accent-color': c.shadow,
          },
        } as LayerSpecification]
      : []),
    {
      id: 'rules', type: 'fill', source: 'rules', layout: { visibility: 'none' },
      paint: { 'fill-color': ['match', ['get', 'status'], ...Object.entries(STATUS_COLOR[theme]).flat(), c.land] as unknown as ExpressionSpecification },
    },
    { id: 'water', type: 'fill', ...base, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': c.water } },
    { id: 'rivers', type: 'line', ...base, 'source-layer': 'waterway', filter: ['!=', ['get', 'brunnel'], 'tunnel'], layout: { 'line-cap': 'round' }, paint: { 'line-color': c.water, 'line-width': byZoom(8, 0.5, 14, 2, 18, 8) } },
    { id: 'ferry', type: 'line', ...base, 'source-layer': 'transportation', filter: is('class', 'ferry'), paint: { 'line-color': c.ferry, 'line-width': 1.2, 'line-dasharray': [3, 3] } },
    { id: 'buildings', type: 'fill', ...base, 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.building } },
    { id: 'tunnels', type: 'line', ...base, 'source-layer': 'transportation', minzoom: 9, filter: all(is('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'), ['==', ['get', 'brunnel'], 'tunnel']), paint: { 'line-color': c.casing, 'line-width': byZoom(9, 1, 14, 4, 18, 14), 'line-dasharray': [1.5, 1] } },
    { id: 'paths', type: 'line', ...base, 'source-layer': 'transportation', minzoom: 13.5, filter: is('class', 'path'), paint: { 'line-color': c.path, 'line-width': byZoom(13.5, 0.7, 18, 3), 'line-dasharray': [2, 1.4] } },
    { id: 'rail', type: 'line', ...base, 'source-layer': 'transportation', minzoom: 9, filter: all(is('class', 'rail'), ['!=', ['get', 'brunnel'], 'tunnel']), paint: { 'line-color': c.rail, 'line-width': byZoom(9, 0.6, 14, 1.6, 18, 4) } },
    minorEdge, middleEdge, mainEdge, bigEdge, minor, middle, main, big,
    { id: 'border-region', type: 'line', ...base, 'source-layer': 'boundary', minzoom: 5, filter: all(['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]), paint: { 'line-color': c.border, 'line-opacity': 0.4, 'line-width': 0.8, 'line-dasharray': [3, 2] } },
    { id: 'border-country', type: 'line', ...base, 'source-layer': 'boundary', filter: all(['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]), layout: { 'line-join': 'round' }, paint: { 'line-color': c.border, 'line-width': byZoom(3, 0.8, 10, 2.6), 'line-opacity': 0.85 } },

    // How many places there are, while single signs would only be a blur.
    {
      id: 'density', type: 'circle', source: 'density', maxzoom: DOTS_UNTIL,
      paint: {
        'circle-color': '#0a5aa8',
        'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 3, ['+', 0.7, ['*', 0.16, ['sqrt', ['get', 'n']]]], 7.4, ['+', 2.4, ['*', 1.5, ['sqrt', ['get', 'n']]]]],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.75, 6.4, 0.5, 7.4, 0],
        'circle-stroke-width': 0,
      },
    },

    // The route as a road with its centre line.
    { id: 'route-edge', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': theme === 'day' ? '#ffffff' : '#000000', 'line-width': byZoom(4, 6, 10, 10, 16, 17) } },
    { id: 'route-road', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': theme === 'day' ? '#2a2d31' : '#dfe3e6', 'line-width': byZoom(4, 4, 10, 7, 16, 13) } },
    { id: 'route-dash', type: 'line', source: 'route', minzoom: 5, paint: { 'line-color': theme === 'day' ? '#ffffff' : '#2a2d31', 'line-width': byZoom(5, 0.6, 10, 1.1, 16, 1.8), 'line-dasharray': [5, 4] } },

    // Names
    { id: 'name-road', type: 'symbol', ...base, 'source-layer': 'transportation_name', minzoom: 13, filter: is('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'), layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': NORMAL, 'text-size': byZoom(13, 11, 18, 16) }, paint: { 'text-color': c.minor, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
    { id: 'name-ref', type: 'symbol', ...base, 'source-layer': 'transportation_name', minzoom: 7, filter: all(is('class', 'motorway', 'trunk', 'primary'), ['has', 'ref']), layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'ref'], 'text-font': BOLD, 'text-size': 10, 'text-rotation-alignment': 'viewport' }, paint: { 'text-color': c.minor, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } },
    { id: 'name-river', type: 'symbol', ...base, 'source-layer': 'waterway', minzoom: 12, layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': NORMAL, 'text-size': 11 }, paint: { 'text-color': c.waterText, 'text-halo-color': c.halo, 'text-halo-width': 1 } },
    { id: 'name-water', type: 'symbol', ...base, 'source-layer': 'water_name', layout: { 'text-field': NAME, 'text-font': NORMAL, 'text-size': byZoom(3, 10, 12, 14), 'text-max-width': 7 }, paint: { 'text-color': c.waterText, 'text-halo-color': c.water, 'text-halo-width': 1 } },
    { id: 'peaks', type: 'symbol', ...base, 'source-layer': 'mountain_peak', minzoom: 11, filter: ['has', 'ele'], layout: { 'text-field': ['concat', '\u25b2\n', NAME, '\n', ['to-string', ['get', 'ele']], ' m'], 'text-font': NORMAL, 'text-size': 10, 'text-line-height': 1.1, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': c.minor, 'text-halo-color': c.halo, 'text-halo-width': 1.2 } },
    { id: 'name-village', type: 'symbol', ...base, 'source-layer': 'place', minzoom: 10, filter: is('class', 'village', 'hamlet', 'suburb'), layout: { 'text-field': NAME, 'text-font': NORMAL, 'text-size': byZoom(10, 11.2, 15, 16), 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
    { id: 'name-town', type: 'symbol', ...base, 'source-layer': 'place', minzoom: 7, filter: is('class', 'town'), layout: { 'text-field': NAME, 'text-font': NORMAL, 'text-size': byZoom(7, 11.5, 14, 19), 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.6 } },
    { id: 'name-city', type: 'symbol', ...base, 'source-layer': 'place', minzoom: 4, filter: is('class', 'city'), layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': byZoom(4, 10.8, 8, 15, 13, 22), 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } },
    { id: 'name-country', type: 'symbol', ...base, 'source-layer': 'place', maxzoom: 7, filter: is('class', 'country'), layout: { 'text-field': NAME, 'text-font': BOLD, 'text-size': byZoom(2, 9, 6, 16), 'text-max-width': 7, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': c.minor, 'text-halo-color': c.halo, 'text-halo-width': 1.6 } },

    {
      id: 'rule-signs', type: 'symbol', source: 'rule-signs',
      layout: {
        visibility: 'none', 'icon-image': ['concat', 'rule-', ['get', 'status']], 'icon-size': byZoom(2.5, 0.5, 4, 0.75, 6, 1), 'icon-padding': 0,
        'text-field': ['get', 'name'], 'text-font': BOLD, 'text-size': byZoom(3, 10, 6, 14), 'text-anchor': 'top', 'text-offset': [0, 1.1], 'text-max-width': 8, 'text-optional': true,
        'symbol-sort-key': ['get', 'sort'],
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.8 },
    },

    // Things you need, low bridges, places to sleep, stops
    {
      id: 'needs', type: 'symbol', source: 'needs', minzoom: 8,
      layout: { 'icon-image': ['concat', 'need-', ['get', 'kind']], 'icon-size': byZoom(8, 0.62, 13, 0.95, 16, 1.1), 'symbol-sort-key': ['get', 'sort'], 'icon-padding': 1 },
    },
    {
      // Never without its number: an empty red ring means "closed to all vehicles".
      id: 'bridges', type: 'symbol', source: 'bridges', minzoom: LIMITS_FROM,
      layout: {
        'icon-image': 'height', 'icon-size': byZoom(LIMITS_FROM, 0.78, 13, 0.88, 16, 1.05), 'text-field': ['get', 'label'],
        'text-font': BOLD, 'text-size': byZoom(LIMITS_FROM, 10.6, 13, 11.8, 16, 13.6), 'text-offset': [0, -0.09], 'symbol-sort-key': ['get', 'height'], 'icon-padding': 1, 'text-padding': 0,
      },
      paint: { 'text-color': '#16181b' },
    },
    {
      id: 'spots', type: 'symbol', source: 'spots', minzoom: SIGNS_FROM,
      layout: {
        // From zoom 11 the price hangs below the sign, both painted as one picture in signs.ts.
        'icon-image': ['step', ['zoom'], ['get', 'icon'], 11, ['case', priced, ['concat', ['get', 'icon'], '|', ['get', 'price']], ['get', 'icon']]],
        'icon-offset': ['step', ['zoom'], ['literal', [0, 0]], 11, ['case', priced, ['literal', [0, 8.5]], ['literal', [0, 0]]]],
        'icon-size': byZoom(6.8, 0.5, 9, 0.72, 12, 0.95, 16, 1.2),
        'symbol-sort-key': ['get', 'sort'], 'icon-padding': 1,
        'text-field': ['step', ['zoom'], '', 12.5, ['get', 'name']], 'text-font': NORMAL, 'text-size': 12.2, 'text-anchor': 'top',
        'text-offset': ['interpolate', ['linear'], ['zoom'], 12, ['case', priced, ['literal', [0, 2.75]], ['literal', [0, 1.35]]], 16, ['case', priced, ['literal', [0, 3.4]], ['literal', [0, 1.6]]]],
        'text-max-width': 9, 'text-optional': true,
      },
      paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.6 },
    },
    {
      id: 'stops', type: 'symbol', source: 'stops',
      layout: { 'icon-image': 'town', 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 2, 1, 2], 'text-field': ['step', ['zoom'], ['get', 'short'], 6.5, ['get', 'label']], 'text-font': BOLD, 'text-size': 12.5, 'text-max-width': 14, 'icon-allow-overlap': true, 'text-allow-overlap': true },
      paint: { 'text-color': '#16181b' },
    },
    { id: 'me-area', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1a7fe0', 'fill-opacity': 0.14 } },
    { id: 'me', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#1a7fe0', 'circle-radius': 7, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } },
    { id: 'chosen', type: 'symbol', source: 'chosen', layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true } },
  ]

  const empty: GeoJSONSourceSpecification = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
  const rules = new Map(COUNTRIES.map((x) => [x.cc, x]))
  const signs = borderShapes.features.flatMap((f) => {
    const of = rules.get(f.properties.cc)
    const size = f.geometry.coordinates.reduce((n, rings) => Math.max(n, rings[0].length), 0) // big countries first
    return of && f.properties.at ? [{ type: 'Feature' as const, properties: { cc: of.cc, name: of.name, status: of.status, sort: -size }, geometry: { type: 'Point' as const, coordinates: f.properties.at } }] : []
  })
  return {
    version: 8,
    'font-faces': LETTERS,
    sources: {
      osm: {
        type: 'vector', url: `${services().map}/planet`,
        attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
      ...(hills
        ? {
            hills: {
              type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 12,
              tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
              attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Hills: Mapzen</a>',
            } as const,
          }
        : {}),
      rules: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: borderShapes.features.map((f) => ({ ...f, properties: { ...f.properties, status: rules.get(f.properties.cc)?.status ?? 'none' } })),
        },
      },
      'rule-signs': { type: 'geojson', data: { type: 'FeatureCollection', features: signs } },
      density: empty, route: empty, needs: empty, bridges: empty, spots: empty, stops: empty, me: empty, chosen: empty,
    },
    layers,
  }
}
