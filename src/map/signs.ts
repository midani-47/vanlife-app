/** Paints the road signs that the map uses as symbols. */
import type { Map as MapLibre } from 'maplibre-gl'
import type { Status } from '../lib/countries'
import { PICTURES, SIGN, type Picture } from './pictograms'

const SLEEP: Picture[] = ['stopover', 'campsite', 'parking', 'rest_area', 'services']
const SERVICE: Picture[] = ['water', 'dump', 'toilets', 'shower', 'laundry', 'lpg', 'repair', 'bottles']

type Ink = CanvasRenderingContext2D

function paint(width: number, height: number, ratio: number, draw: (c: Ink) => void): ImageData {
  const canvas = document.createElement('canvas')
  canvas.width = width * ratio
  canvas.height = height * ratio
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.scale(ratio, ratio)
  draw(c)
  return c.getImageData(0, 0, canvas.width, canvas.height)
}

function plate(c: Ink, x: number, y: number, w: number, h: number, r: number, fill: string) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
}

function picture(c: Ink, name: Picture, x: number, y: number, size: number, color: string) {
  c.save()
  c.translate(x, y)
  c.scale(size / 24, size / 24)
  c.fillStyle = color
  c.fill(new Path2D(PICTURES[name]), 'evenodd')
  c.restore()
}

/** Blue with a white picture: a place to stay. */
function sleepSign(c: Ink, name: Picture, x: number, y: number, s: number) {
  plate(c, x, y, s, s, s * 0.2, 'rgba(0,0,0,.45)')
  plate(c, x + 0.8, y + 0.8, s - 1.6, s - 1.6, s * 0.18, SIGN.white)
  plate(c, x + 2.2, y + 2.2, s - 4.4, s - 4.4, s * 0.13, SIGN.blue)
  picture(c, name, x + s * 0.16, y + s * 0.16, s * 0.68, SIGN.white)
}

/** Blue frame, white field, black picture: a thing you need. */
function serviceSign(c: Ink, name: Picture, x: number, y: number, s: number) {
  plate(c, x, y, s, s, s * 0.2, 'rgba(255,255,255,.95)')
  plate(c, x + 0.9, y + 0.9, s - 1.8, s - 1.8, s * 0.17, SIGN.blue)
  plate(c, x + 3, y + 3, s - 6, s - 6, s * 0.08, SIGN.white)
  picture(c, name, x + s * 0.2, y + s * 0.2, s * 0.6, SIGN.black)
}

/** The same sign with a red bar: your van does not fit. */
function crossed(c: Ink, name: Picture, s: number) {
  plate(c, 0, 0, s, s, s * 0.2, 'rgba(0,0,0,.35)')
  plate(c, 0.8, 0.8, s - 1.6, s - 1.6, s * 0.18, '#f4f5f6')
  picture(c, name, s * 0.18, s * 0.18, s * 0.64, '#8b9197')
  c.strokeStyle = SIGN.red
  c.lineWidth = 2.4
  c.lineCap = 'round'
  c.beginPath()
  c.moveTo(4.5, s - 4.5)
  c.lineTo(s - 4.5, 4.5)
  c.stroke()
}

/** A sign on its pole, for the place that is open right now. */
function onPole(c: Ink, w: number, h: number, draw: () => void) {
  c.fillStyle = 'rgba(0,0,0,.28)'
  c.beginPath()
  c.ellipse(w / 2, h - 3.5, 8, 3, 0, 0, 7)
  c.fill()
  c.fillStyle = '#ffffff'
  c.fillRect(w / 2 - 2.6, 20, 5.2, h - 23.5)
  c.fillStyle = '#7d848b'
  c.fillRect(w / 2 - 1.6, 20, 3.2, h - 24)
  draw()
}

const PLATE = 16
const PLATE_FONT = '700 11.5px "Barlow Semi Condensed"'

/** The white extra plate below a sign, with the price on it. */
function pricePlate(c: Ink, price: string, x: number, y: number, w: number) {
  plate(c, x, y, w, PLATE, 3.5, 'rgba(0,0,0,.6)')
  plate(c, x + 1, y + 1, w - 2, PLATE - 2, 2.6, SIGN.white)
  c.font = PLATE_FONT
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = SIGN.black
  c.fillText(price, x + w / 2, y + PLATE / 2 + 0.6)
}

/** The red ring with the two black arrows; the map writes the height into it. */
function heightSign(c: Ink, s: number) {
  c.beginPath()
  c.arc(s / 2, s / 2, s / 2, 0, 7)
  c.fillStyle = 'rgba(255,255,255,.95)'
  c.fill()
  c.beginPath()
  c.arc(s / 2, s / 2, s / 2 - 1, 0, 7)
  c.fillStyle = SIGN.red
  c.fill()
  c.beginPath()
  c.arc(s / 2, s / 2, s / 2 - 5, 0, 7)
  c.fillStyle = SIGN.white
  c.fill()
  c.fillStyle = SIGN.black
  for (const [tip, base] of [[s * 0.33, s * 0.2], [s * 0.67, s * 0.8]]) {
    c.beginPath()
    c.moveTo(s / 2, tip)
    c.lineTo(s / 2 - 4, base)
    c.lineTo(s / 2 + 4, base)
    c.fill()
  }
}

/** What a country says about nights outside campsites; the same signs as in signs.tsx. */
function ruleSign(c: Ink, status: Status, s: number) {
  c.lineCap = c.lineJoin = 'round'
  const line = (points: number[][], width: number, color: string) => {
    c.beginPath()
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke()
  }
  const disc = (r: number, color: string) => {
    c.beginPath()
    c.arc(s / 2, s / 2, r, 0, 7)
    c.fillStyle = color
    c.fill()
  }
  if (status === 'ok' || status === 'rest') {
    plate(c, 0, 0, s, s, 6, SIGN.white)
    plate(c, 1.6, 1.6, s - 3.2, s - 3.2, 4.6, status === 'ok' ? SIGN.green : SIGN.blue)
  }
  if (status === 'ok') line([[8, 15.4], [12.8, 20.2], [22, 10]], 3.4, SIGN.white)
  if (status === 'rest') {
    disc(9, SIGN.white)
    line([[15, 9.4], [15, 15.4], [19, 17.8]], 2.2, SIGN.black)
  }
  if (status === 'local') {
    const triangle = [[15, 4], [27, 25.4], [3, 25.4], [15, 4]]
    line(triangle, 6.4, SIGN.white)
    line(triangle, 3.8, SIGN.red)
    c.fillStyle = SIGN.white
    c.fill()
    line([[15, 11.6], [15, 17.6]], 2.8, SIGN.black)
    line([[15, 21.8], [15, 21.8]], 3.2, SIGN.black)
  }
  if (status === 'no') {
    disc(s / 2, SIGN.white)
    disc(s / 2 - 1.3, SIGN.red)
    disc(s / 2 - 5, SIGN.white)
    picture(c, 'stopover', 8.4, 8.4, 13.2, SIGN.black)
    line([[8.2, 8.2], [21.8, 21.8]], 2.6, SIGN.red)
  }
}

const sharpness = () => Math.min(3, Math.max(2, Math.ceil(devicePixelRatio)))

/**
 * Paints a sign together with its price when the map first asks for it. The
 * name says what is needed: "spot-campsite|24 €", or "up-..." for one on a pole.
 * As one picture they can never be torn apart when the map gets crowded.
 */
export async function addPriceSign(map: MapLibre, name: string): Promise<void> {
  const [, size, kind, price] = name.match(/^(spot|up)-(\w+)\|(.+)$/) ?? []
  if (!price) return
  await document.fonts.load(PLATE_FONT, price).catch(() => undefined)
  if (map.hasImage(name)) return
  const ratio = sharpness()
  const ruler = document.createElement('canvas').getContext('2d')!
  ruler.font = PLATE_FONT
  const text = Math.ceil(ruler.measureText(price).width) + 11
  const add = (w: number, h: number, draw: (c: Ink) => void) => map.addImage(name, paint(w, h, ratio, draw), { pixelRatio: ratio })
  if (size === 'spot') {
    const w = Math.max(28, text)
    add(w, 28 + PLATE + 1, (c) => {
      sleepSign(c, kind as Picture, (w - 28) / 2, 0, 28)
      pricePlate(c, price, 0, 29, w)
    })
  } else {
    const w = Math.max(48, text + 4)
    add(w, 74 + PLATE, (c) =>
      onPole(c, w, 74 + PLATE, () => {
        sleepSign(c, kind as Picture, (w - 44) / 2, 1, 44)
        pricePlate(c, price, (w - Math.max(40, text)) / 2, 46, Math.max(40, text))
      }),
    )
  }
}

export function addSigns(map: MapLibre): void {
  const ratio = sharpness()
  const add = (name: string, w: number, h: number, draw: (c: Ink) => void, more: object = {}) => {
    if (!map.hasImage(name)) map.addImage(name, paint(w, h, ratio, draw), { pixelRatio: ratio, ...more })
  }
  for (const k of SLEEP) {
    add(`spot-${k}`, 28, 28, (c) => sleepSign(c, k, 0, 0, 28))
    add(`spot-${k}-no`, 28, 28, (c) => crossed(c, k, 28))
    add(`up-${k}`, 48, 74, (c) => onPole(c, 48, 74, () => sleepSign(c, k, 2, 1, 44)))
  }
  for (const k of SERVICE) {
    add(`need-${k}`, 25, 25, (c) => serviceSign(c, k, 0, 0, 25))
    add(`up-${k}`, 48, 74, (c) => onPole(c, 48, 74, () => serviceSign(c, k, 4, 3, 40)))
  }
  add('up-point', 48, 74, (c) =>
    onPole(c, 48, 74, () => {
      plate(c, 3, 8, 42, 28, 6, SIGN.black)
      plate(c, 5, 10, 38, 24, 4.5, SIGN.yellow)
      c.beginPath()
      c.arc(24, 22, 5, 0, 7)
      c.fillStyle = SIGN.black
      c.fill()
    }),
  )
  add('height', 38, 38, (c) => heightSign(c, 38))
  for (const status of ['ok', 'rest', 'local', 'no'] as const) add(`rule-${status}`, 30, 30, (c) => ruleSign(c, status, 30))
  // The yellow town sign; its middle stretches with the text.
  const at = (x: number) => x * ratio
  add('town', 32, 26, (c) => {
    plate(c, 0, 0, 32, 26, 6, 'rgba(255,255,255,.9)')
    plate(c, 1, 1, 30, 24, 5, SIGN.black)
    plate(c, 2.6, 2.6, 26.8, 20.8, 3.6, SIGN.yellow)
  }, { stretchX: [[at(9), at(23)]], stretchY: [[at(9), at(17)]], content: [at(7), at(4), at(25), at(22)] })
}
