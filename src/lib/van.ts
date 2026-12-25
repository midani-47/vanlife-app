/** The van: its size, tanks and power, and whether it fits somewhere. */
import { openOn, type Open } from './hours'
import { fact, type Spot } from './spots'

export type DeviceId = 'fridge' | 'lights' | 'phones' | 'laptop' | 'fan' | 'internet' | 'coffee' | 'induction' | 'cpap' | 'tv'

export type Van = {
  preset: string
  name: string
  /** Outside dimensions in centimetres, everything on the roof included. */
  length: number
  width: number
  height: number
  popTop: boolean
  /** Kilograms, from the registration document. */
  maxMass: number
  emptyMass: number
  people: number
  batteryAh: number
  batteryType: 'lithium' | 'agm'
  solarWatt: number
  /** Watt-hours a day per device; 0 or missing = not on board. */
  devices: Partial<Record<DeviceId, number>>
  freshLitres: number
  greyLitres: number
  /** Litres each person uses in a day. */
  waterPerDay: number
  toilet: 'cassette' | 'separating' | 'none'
  toiletLitres: number
  heating: 'diesel' | 'gas' | 'none'
  insulation: 'good' | 'average' | 'poor'
  /** Gas on board in kilograms, all bottles or the tank together. */
  gasKg: number
  cooksWithGas: boolean
  /** An absorption fridge that runs on gas while standing. */
  gasFridge: boolean
  fuel: 'diesel' | 'petrol' | 'electric'
  fuelTank: number
  /** Litres (or kWh) per 100 km. */
  consumption: number
  fuelPrice: number
  /** What you load on top: clothes, food, tools; bikes on the rack. */
  luggageKg: number
  bikesKg: number
}

/** How full things are right now, each from 0 to 1. */
export type Levels = { battery: number; fresh: number; grey: number; toilet: number; gas: number; fuel: number }

export const FULL: Levels = { battery: 1, fresh: 1, grey: 0, toilet: 0, gas: 1, fuel: 0.75 }

export const DEVICES: Record<DeviceId, { label: string; wh: number; hint: string }> = {
  fridge: { label: 'Compressor fridge', wh: 450, hint: 'About 45 litres at 25 °C; the app adjusts it to the weather' },
  lights: { label: 'LED lights', wh: 50, hint: '10 W for 5 hours' },
  phones: { label: 'Phones and camera', wh: 40, hint: 'Two full charges and a bit' },
  laptop: { label: 'Laptop', wh: 240, hint: '60 W for 4 hours' },
  fan: { label: 'Roof fan', wh: 160, hint: '20 W for 8 hours' },
  internet: { label: 'Router or satellite dish', wh: 240, hint: '30 W for 8 hours' },
  coffee: { label: 'Coffee machine', wh: 120, hint: 'Two cups on the inverter' },
  induction: { label: 'Induction hob', wh: 700, hint: 'Cooking one warm meal for two' },
  cpap: { label: 'CPAP machine', wh: 280, hint: '35 W for 8 hours, without humidifier' },
  tv: { label: 'Television', wh: 75, hint: '25 W for 3 hours' },
}

type Preset = { id: string; label: string; example: string } & Pick<
  Van,
  'length' | 'width' | 'height' | 'popTop' | 'maxMass' | 'emptyMass' | 'consumption' | 'fuelTank' | 'batteryAh' | 'solarWatt' |
    'freshLitres' | 'greyLitres' | 'toilet' | 'toiletLitres' | 'heating' | 'insulation' | 'gasKg' | 'fuel'
>

/** Typical values to start from. The registration document has the real ones. */
export const PRESETS: Preset[] = [
  {
    id: 'mini', label: 'Mini camper', example: 'Caddy, Berlingo, Dokker',
    length: 450, width: 186, height: 186, popTop: false, maxMass: 2300, emptyMass: 1650, consumption: 6, fuelTank: 50,
    batteryAh: 50, solarWatt: 0, freshLitres: 20, greyLitres: 10, toilet: 'none', toiletLitres: 0,
    heating: 'none', insulation: 'poor', gasKg: 1, fuel: 'diesel',
  },
  {
    id: 'bus', label: 'Camper bus', example: 'VW T5, T6.1, Vito, Trafic',
    length: 490, width: 190, height: 199, popTop: true, maxMass: 3080, emptyMass: 2450, consumption: 8, fuelTank: 70,
    batteryAh: 80, solarWatt: 100, freshLitres: 30, greyLitres: 30, toilet: 'none', toiletLitres: 0,
    heating: 'diesel', insulation: 'poor', gasKg: 2.8, fuel: 'diesel',
  },
  {
    id: 'l2h2', label: 'Panel van, 5.4 m', example: 'Ducato L2H2, Sprinter short',
    length: 541, width: 205, height: 260, popTop: false, maxMass: 3500, emptyMass: 2750, consumption: 9, fuelTank: 90,
    batteryAh: 100, solarWatt: 150, freshLitres: 80, greyLitres: 70, toilet: 'cassette', toiletLitres: 17,
    heating: 'diesel', insulation: 'average', gasKg: 5, fuel: 'diesel',
  },
  {
    id: 'l3h2', label: 'Panel van, 6 m', example: 'Ducato L3H2, Transit L3, Crafter',
    length: 599, width: 205, height: 265, popTop: false, maxMass: 3500, emptyMass: 2900, consumption: 9.5, fuelTank: 90,
    batteryAh: 200, solarWatt: 200, freshLitres: 100, greyLitres: 90, toilet: 'cassette', toiletLitres: 18,
    heating: 'diesel', insulation: 'average', gasKg: 11, fuel: 'diesel',
  },
  {
    id: 'l4h3', label: 'Long high van, 6.4 m', example: 'Ducato L4H3, Sprinter long',
    length: 636, width: 205, height: 285, popTop: false, maxMass: 3500, emptyMass: 3000, consumption: 10.5, fuelTank: 90,
    batteryAh: 200, solarWatt: 300, freshLitres: 110, greyLitres: 90, toilet: 'cassette', toiletLitres: 18,
    heating: 'gas', insulation: 'average', gasKg: 22, fuel: 'diesel',
  },
  {
    id: 'alcove', label: 'Motorhome, 7 m', example: 'Coachbuilt, with or without alcove',
    length: 699, width: 232, height: 310, popTop: false, maxMass: 3500, emptyMass: 3050, consumption: 11.5, fuelTank: 90,
    batteryAh: 200, solarWatt: 200, freshLitres: 120, greyLitres: 100, toilet: 'cassette', toiletLitres: 18,
    heating: 'gas', insulation: 'good', gasKg: 22, fuel: 'diesel',
  },
]

export function vanFrom(presetId: string, keep?: Partial<Van>): Van {
  const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[3]
  const { id, label: _label, example: _example, ...size } = p
  return {
    name: '', people: 2, batteryType: 'lithium', waterPerDay: 10, cooksWithGas: true, gasFridge: false, fuelPrice: 1.65, luggageKg: 120, bikesKg: 0,
    devices: { fridge: DEVICES.fridge.wh, lights: DEVICES.lights.wh, phones: DEVICES.phones.wh },
    ...keep, ...size, preset: id,
  }
}

export const metres = (cm: number) => (cm / 100).toFixed(2).replace(/0$/, '') + ' m'

export type Fit = {
  /** false = does not work with this van; null = nothing recorded that speaks for or against. */
  ok: boolean | null
  /** Short sentences, the reasons first. */
  why: string[]
  open: Open
}

/** Can this van stay here on this date? */
export function fit(van: Van, s: Spot, date: Date): Fit {
  const why: string[] = []
  const open = openOn(s.hours, date)
  if (s.maxHeight && s.maxHeight * 100 < van.height)
    why.push(`Height limit ${metres(s.maxHeight * 100)}, your van is ${metres(van.height)}`)
  if (s.maxLength && s.maxLength * 100 < van.length)
    why.push(`Length limit ${metres(s.maxLength * 100)}, your van is ${metres(van.length)}`)
  if (s.maxWeight && s.maxWeight * 1000 < van.maxMass)
    why.push(`Weight limit ${s.maxWeight} t, your van is registered for ${van.maxMass / 1000} t`)
  if (why.length) return { ok: false, why, open }
  if (fact(s, 'motorhome') === false)
    return { ok: false, why: [fact(s, 'tent') ? 'For tents only' : 'Not for motorhomes'], open }
  const measured = Boolean(s.maxHeight || s.maxLength || s.maxWeight)
  const welcome = fact(s, 'motorhome') === true || s.kind === 'stopover'
  if (measured) return { ok: true, why: ['Your van is inside the size limits'], open }
  if (welcome) return { ok: true, why: ['Motorhomes are welcome, no size limit recorded'], open }
  return { ok: null, why: ['Nothing recorded about vans or size limits'], open }
}

/** Is a road limit too low for the van? 5 cm of air is the least you want. */
export const tooLow = (van: Van, limitCm: number) => limitCm < van.height + 5

/** Weight of everything on board, in kilograms. Steel gas bottles weigh about as much as the gas in them. */
export function load(van: Van, levels: Levels) {
  const parts = {
    people: van.people * 75,
    water: Math.round(levels.fresh * van.freshLitres + levels.grey * van.greyLitres + levels.toilet * van.toiletLitres),
    gas: Math.round(levels.gas * van.gasKg + van.gasKg * 1.2),
    luggage: van.luggageKg,
    bikes: van.bikesKg,
  }
  const total = van.emptyMass + Object.values(parts).reduce((a, b) => a + b, 0)
  return { parts, total, left: van.maxMass - total }
}

const CABLES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120]
const FUSES = [5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 175, 200, 250, 300, 400]

/**
 * Cable and fuse for a consumer. Two rules, the stricter one wins: at most 3 A
 * per square millimetre (Victron, "Wiring Unlimited"), and at most 2.5 % of the
 * voltage lost on the way there and back.
 */
export function wire(watts: number, volts: number, metresOneWay: number) {
  const amps = watts / volts
  const fuse = FUSES.find((f) => f >= amps * 1.25) ?? null
  const byHeat = amps / 3
  const byLoss = (2 * metresOneWay * amps * 0.0173) / (0.025 * volts)
  const carries = (mm2: number) => mm2 * (mm2 <= 10 ? 5 : mm2 <= 35 ? 4.4 : 3.6) // the cable must outlast its fuse
  const cable = CABLES.find((a) => a >= Math.max(byHeat, byLoss) && (!fuse || carries(a) >= fuse)) ?? null
  const loss = cable ? (2 * metresOneWay * amps * 0.0173) / cable : null
  return { amps, cable, fuse, loss, longCable: byLoss > byHeat }
}
