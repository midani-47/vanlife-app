/**
 * How long can you stay before something runs out?
 *
 * The van is played forward hour by hour with the real forecast: the sun
 * charges the battery, the fridge works harder when it is warm, the heater
 * burns fuel when it is cold, water goes from one tank into the other. The
 * first thing that is empty (or full) ends the stay.
 *
 * All constants are here in one place, with the reason next to them.
 */
import { partOfDay } from './format'
import { DEVICES, type DeviceId, type Levels, type Van } from './van'
import { localHour, type Weather } from './weather'

/** Share of the nominal panel power that arrives in the battery: wiring, controller, dirt. */
const SOLAR_YIELD = 0.78
/** Panels lose about 0.35 % per degree above 25 °C, and on a van roof they get hot. */
const SOLAR_HEAT_LOSS = 0.0035
const BATTERY = {
  lithium: { volts: 12.8, floor: 0.1, charge: 0.95 },
  agm: { volts: 12, floor: 0.5, charge: 0.82 }, // deeper than half wears lead batteries out
}
/** Heat that leaks through walls and windows, watts per degree of difference. */
const HEAT_LEAK = { good: 50, average: 80, poor: 130 }
const DAY_TARGET = 19
const NIGHT_TARGET = 14
const BODY_HEAT = 80 // watts per person
const HEATER = {
  diesel: { perUnit: 8, fan: 22 }, // useful kWh per litre, watts for fan and pump
  gas: { perUnit: 11.5, fan: 15 }, // useful kWh per kilogram
}
/** Kilograms of gas a day: cooking per person, and an absorption fridge. */
const COOKING_GAS = 0.07
const FRIDGE_GAS = 0.3
/** Water that ends in the waste tank; the rest is drunk, cooked away or flushed. */
export const GREY_SHARE = 0.85
/** Litres per person and day into the toilet tank, flush included. */
export const TOILET_USE = { cassette: 2.7, separating: 1.4, none: 0 }
/** Fuel you need to drive on. */
const FUEL_RESERVE = 0.15

export type ResourceId = 'battery' | 'fresh' | 'grey' | 'toilet' | 'gas' | 'fuel' | 'rule'

export type Resource = {
  id: ResourceId
  /** When it is empty or full; null = not within the forecast. */
  ends: number | null
  /** Level now and after 24 hours, 0 to 1. */
  now: number
  tomorrow: number
}

export type Stay = {
  start: number
  until: number
  resources: Resource[]
  first: Resource | null
  curve: { t: number; soc: number; solar: number; use: number }[]
  floor: number
  solarPerDay: number
  usePerDay: number
  heatingHours: number
}

export const usesGas = (van: Van) => van.gasKg > 0 && (van.cooksWithGas || van.gasFridge || van.heating === 'gas')

export type StayOptions = {
  start: number
  /** Share of the sun that reaches the roof: 1 open sky, 0.5 some trees, 0.15 full shade. */
  sky: number
  /** Longest stay allowed at this place, in hours. */
  maxStay?: number | null
  /** An errand on the way: at this time these are charged, filled or emptied. */
  service?: { at: number; ids: ResourceId[] }
}

export function simulate(van: Van, levels: Levels, w: Weather, o: StayOptions): Stay | null {
  const hours = w.hours.filter((h) => h.t + 3_600_000 > o.start)
  if (hours.length < 24) return null

  const battery = BATTERY[van.batteryType]
  const capacity = Math.max(1, van.batteryAh * battery.volts)
  const fridge = van.gasFridge ? 0 : (van.devices.fridge ?? 0)
  const other = (Object.keys(DEVICES) as DeviceId[])
    .filter((d) => d !== 'fridge')
    .reduce((sum, d) => sum + (van.devices[d] ?? 0), 0)
  const water = (van.people * van.waterPerDay) / 24
  const toiletRate = (van.people * TOILET_USE[van.toilet]) / 24

  let soc = levels.battery
  let fresh = levels.fresh * van.freshLitres
  let grey = levels.grey * van.greyLitres
  let toilet = levels.toilet * van.toiletLitres
  let gas = levels.gas * van.gasKg
  let fuel = levels.fuel * van.fuelTank

  const ends: Partial<Record<ResourceId, number>> = {}
  const later: Partial<Record<ResourceId, number>> = {}
  const curve: Stay['curve'] = [{ t: Math.max(o.start, hours[0].t), soc, solar: 0, use: 0 }]
  let solarTotal = 0
  let useTotal = 0
  let heatingHours = 0
  let served = false

  hours.forEach((h, i) => {
    if (o.service && !served && h.t >= o.service.at) {
      served = true
      const { ids } = o.service
      if (ids.includes('battery')) soc = 1
      if (ids.includes('fresh')) fresh = van.freshLitres
      if (ids.includes('grey')) grey = 0
      if (ids.includes('toilet')) toilet = 0
      if (ids.includes('gas')) gas = van.gasKg
      if (ids.includes('fuel')) fuel = van.fuelTank
      for (const id of ids) delete ends[id]
    }
    const clock = localHour(w, h.t)
    const awake = clock >= 8 && clock < 23
    const target = clock >= 7 && clock < 22 ? DAY_TARGET : NIGHT_TARGET

    const cellTemp = h.temp + h.sun * (25 / 800 + 10 / 1000)
    const solar = van.solarWatt * (h.sun / 1000) * (1 - SOLAR_HEAT_LOSS * (cellTemp - 25)) * SOLAR_YIELD * o.sky

    const need = HEAT_LEAK[van.insulation] * (target - h.temp) - BODY_HEAT * van.people
    const heats = van.heating !== 'none' && need > 0
    const inside = heats ? target : h.temp + 3 + (h.sun / 1000) * 8 * o.sky
    let use = fridge * Math.min(2, Math.max(0.35, (inside - 4) / 21)) * (1 / 24) + (awake ? other / 15 : 0)
    if (heats && van.heating !== 'none') {
      heatingHours++
      const heater = HEATER[van.heating]
      use += heater.fan
      if (van.heating === 'diesel') fuel -= need / 1000 / heater.perUnit
      else gas -= need / 1000 / heater.perUnit
    }
    if (van.cooksWithGas) gas -= (COOKING_GAS * van.people) / 24
    if (van.gasFridge) gas -= FRIDGE_GAS / 24

    const net = solar - use
    soc = Math.min(1, soc + (net > 0 ? net * battery.charge : net) / capacity)
    solarTotal += solar
    useTotal += use
    fresh -= water
    grey += water * GREY_SHARE
    toilet += toiletRate

    const end = h.t + 3_600_000
    const mark = (id: ResourceId, over: boolean) => {
      if (over && ends[id] === undefined) ends[id] = end
    }
    mark('battery', soc <= battery.floor)
    mark('fresh', fresh <= 0)
    if (van.greyLitres) mark('grey', grey >= van.greyLitres)
    if (van.toilet !== 'none' && van.toiletLitres) mark('toilet', toilet >= van.toiletLitres)
    if (usesGas(van)) mark('gas', gas <= 0)
    if (van.heating === 'diesel' && van.fuel === 'diesel') mark('fuel', fuel <= van.fuelTank * FUEL_RESERVE)
    soc = Math.max(0, soc)
    curve.push({ t: end, soc, solar, use })
    if (i === 23) {
      later.battery = soc
      later.fresh = share(fresh, van.freshLitres)
      later.grey = share(grey, van.greyLitres)
      later.toilet = share(toilet, van.toiletLitres)
      later.gas = share(gas, van.gasKg)
      later.fuel = share(fuel, van.fuelTank)
    }
  })

  const until = hours[hours.length - 1].t + 3_600_000
  const resources: Resource[] = [
    { id: 'battery', now: levels.battery },
    { id: 'fresh', now: levels.fresh },
    ...(van.greyLitres ? [{ id: 'grey' as const, now: levels.grey }] : []),
    ...(van.toilet !== 'none' && van.toiletLitres ? [{ id: 'toilet' as const, now: levels.toilet }] : []),
    ...(usesGas(van) ? [{ id: 'gas' as const, now: levels.gas }] : []),
    ...(van.heating === 'diesel' && van.fuel === 'diesel' ? [{ id: 'fuel' as const, now: levels.fuel }] : []),
  ].map((r) => ({ id: r.id as ResourceId, now: r.now, ends: ends[r.id as ResourceId] ?? null, tomorrow: later[r.id as ResourceId] ?? r.now }))
  if (o.maxStay) {
    const end = o.start + o.maxStay * 3_600_000
    resources.push({ id: 'rule', now: 0, tomorrow: Math.min(1, 24 / o.maxStay), ends: end <= until ? end : null })
  }
  resources.sort((a, b) => (a.ends ?? Infinity) - (b.ends ?? Infinity))
  const days = hours.length / 24
  return {
    start: o.start, until, resources, first: resources[0]?.ends ? resources[0] : null, curve, floor: battery.floor,
    solarPerDay: solarTotal / days, usePerDay: useTotal / days, heatingHours,
  }
}

const share = (value: number, size: number) => (size ? Math.max(0, Math.min(1, value / size)) : 0)

export const RESOURCE_WORDS: Record<ResourceId, { name: string; ends: string }> = {
  battery: { name: 'Battery', ends: 'the battery is at its reserve' },
  fresh: { name: 'Fresh water', ends: 'the fresh water is gone' },
  grey: { name: 'Waste water', ends: 'the waste water tank is full' },
  toilet: { name: 'Toilet', ends: 'the toilet is full' },
  gas: { name: 'Gas', ends: 'the gas is gone' },
  fuel: { name: 'Heating fuel', ends: 'the heater has used all but 15 % of the tank' },
  rule: { name: 'Allowed stay', ends: 'the allowed stay is over' },
}

const FIX: Partial<Record<ResourceId, string>> = {
  battery: 'Charge it fully, on a hook-up or a long drive',
  fresh: 'Fill up with water',
  grey: 'Empty the waste water',
  toilet: 'Empty the toilet',
  gas: 'Change the gas bottle',
  fuel: 'Refuel',
}
const list = (x: string[]) => (x.length < 2 ? x.join() : `${x.slice(0, -1).join(', ')} and ${x.at(-1)}`)

/**
 * The stay in words: when it ends and why, what helps, and until when it helps.
 * For the last part the van is played forward once more with that errand done,
 * because a battery that lasted two days will only last two days again.
 */
export function explain(stay: Stay, van: Van, levels: Levels, w: Weather, o: StayOptions, rule = RESOURCE_WORDS.rule.ends): { until: string; errand: ResourceId[]; text: string } | null {
  const { first, resources } = stay
  if (!first) return null
  const until = partOfDay(first.ends!, w.zone)
  // What runs out in the same part of a day is one errand.
  const errand = resources.filter((r) => r.ends && partOfDay(r.ends, w.zone) === until).map((r) => r.id)
  let text = `Then ${list(errand.map((id) => (id === 'rule' ? rule : RESOURCE_WORDS[id].ends)))}.`
  if (errand.every((id) => FIX[id])) {
    const after = simulate(van, levels, w, { ...o, service: { at: first.ends!, ids: errand } })
    const next = after?.first ? `until ${partOfDay(after.first.ends!, w.zone)}` : 'longer than the forecast reaches'
    const job = errand.length === 1 ? FIX[first.id] : errand.length === 2 ? 'Take care of both' : 'Take care of all that'
    if (next !== `until ${until}`) text += ` ${job}, and you can stay ${next}.`
  }
  return { until, errand, text }
}

/** Days of use a full tank gives, for the overview of the van without weather. */
export function autonomy(van: Van): { id: ResourceId; days: number }[] {
  const out: { id: ResourceId; days: number }[] = []
  const water = van.people * van.waterPerDay
  if (water) {
    out.push({ id: 'fresh', days: van.freshLitres / water })
    if (van.greyLitres) out.push({ id: 'grey', days: van.greyLitres / (water * GREY_SHARE) })
  }
  const t = van.people * TOILET_USE[van.toilet]
  if (t && van.toiletLitres) out.push({ id: 'toilet', days: van.toiletLitres / t })
  const b = BATTERY[van.batteryType]
  const use = Object.values(van.devices).reduce((a, x) => a + (x ?? 0), 0)
  if (use) out.push({ id: 'battery', days: (van.batteryAh * b.volts * (1 - b.floor)) / use })
  return out.sort((a, x) => a.days - x.days)
}
