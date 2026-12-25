/** My van: size, tanks, power and weight, plus a wiring helper and checklists. */
import { RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { CHECKLISTS } from '../data/checklists'
import { count, days, percent } from '../lib/format'
import { autonomy, RESOURCE_WORDS } from '../lib/stay'
import { DEVICES, load, metres, PRESETS, vanFrom, wire, type DeviceId, type Van } from '../lib/van'
import { saved, useSaved } from '../state/store'
import { Choice, NumberField, Section, Switch } from './bits'
import { HeightSign } from './signs'
import { LevelSliders } from './Stay'
import { VanDrawing } from './VanDrawing'

const set = (v: Partial<Van>) => saved.set((s) => ({ van: { ...s.van, ...v }, vanChosen: true }))

function Size({ van }: { van: Van }) {
  return (
    <Section title="Size" note={`${metres(van.length)} x ${metres(van.width)} x ${metres(van.height)}`} open={!van.name && van.preset === ''}>
      <p className="soft">Measure the height with everything on the roof: vents, box, panels. Do it once with a tape, it is the most important number here.</p>
      <div className="fields">
        <NumberField label="Height" unit="cm" min={120} max={400} value={van.height} onChange={(height) => set({ height })} />
        <NumberField label="Length" unit="cm" min={300} max={1200} value={van.length} onChange={(length) => set({ length })} hint="With bike rack" />
        <NumberField label="Width" unit="cm" min={140} max={260} value={van.width} onChange={(width) => set({ width })} hint="Without mirrors" />
      </div>
      <Switch label="Pop-top roof" on={van.popTop} onChange={(popTop) => set({ popTop })} />
    </Section>
  )
}

function Power({ van }: { van: Van }) {
  const use = (Object.keys(DEVICES) as DeviceId[]).reduce((n, d) => n + (van.devices[d] ?? 0), 0)
  return (
    <Section title="Battery and solar" note={`${van.batteryAh} Ah, ${van.solarWatt} W`}>
      <div className="fields">
        <NumberField label="Living battery" unit="Ah" max={2000} value={van.batteryAh} onChange={(batteryAh) => set({ batteryAh })} />
        <NumberField label="Solar panels" unit="W" max={2000} value={van.solarWatt} onChange={(solarWatt) => set({ solarWatt })} />
      </div>
      <Choice label="Battery type" value={van.batteryType} onChange={(batteryType) => set({ batteryType })} options={[['lithium', 'Lithium (LiFePO4)'], ['agm', 'Lead, AGM or gel']]} />
      <h3>What draws power on a normal day</h3>
      <ul className="devices">
        {(Object.keys(DEVICES) as DeviceId[]).map((d) => {
          const wh = van.devices[d] ?? 0
          return (
            <li key={d}>
              <label className="check">
                <input type="checkbox" checked={wh > 0} onChange={(e) => set({ devices: { ...van.devices, [d]: e.target.checked ? DEVICES[d].wh : 0 } })} />
                <span>{DEVICES[d].label}<small>{DEVICES[d].hint}</small></span>
              </label>
              {wh > 0 && (
                <span className="input-unit small">
                  <input
                    inputMode="numeric" defaultValue={wh} key={wh === DEVICES[d].wh ? 'std' : 'own'} aria-label={`${DEVICES[d].label}, watt-hours a day`}
                    onBlur={(e) => {
                      const n = Number(e.target.value)
                      if (Number.isFinite(n) && n >= 0 && n < 20000) set({ devices: { ...van.devices, [d]: n } })
                    }}
                  />
                  <span aria-hidden="true">Wh</span>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <p><strong>{count(use)} Wh a day</strong> at 25 °C. The forecast page adjusts the fridge and adds the heater.</p>
    </Section>
  )
}

function Water({ van }: { van: Van }) {
  return (
    <Section title="Water and toilet" note={`${van.freshLitres} l fresh`}>
      <div className="fields">
        <NumberField label="Fresh water" unit="l" max={1000} value={van.freshLitres} onChange={(freshLitres) => set({ freshLitres })} />
        <NumberField label="Waste water" unit="l" max={1000} value={van.greyLitres} onChange={(greyLitres) => set({ greyLitres })} />
        <NumberField label="Water per person" unit="l a day" min={1} max={100} value={van.waterPerDay} onChange={(waterPerDay) => set({ waterPerDay })} hint="Thrifty 5, normal 10, with showers 20" />
      </div>
      <Choice label="Toilet" value={van.toilet} onChange={(toilet) => set({ toilet, toiletLitres: toilet === 'none' ? 0 : van.toiletLitres || (toilet === 'cassette' ? 18 : 8) })} options={[['cassette', 'Cassette'], ['separating', 'Dry toilet'], ['none', 'None']]} />
      {van.toilet !== 'none' && <NumberField label={van.toilet === 'cassette' ? 'Cassette' : 'Urine container'} unit="l" min={1} max={200} value={van.toiletLitres} onChange={(toiletLitres) => set({ toiletLitres })} />}
    </Section>
  )
}

function Heat({ van }: { van: Van }) {
  return (
    <Section title="Heating and gas" note={van.heating === 'none' ? 'no heater' : `${van.heating} heater`}>
      <h3>Heater</h3>
      <Choice label="Heater" value={van.heating} onChange={(heating) => set({ heating })} options={[['diesel', 'Diesel'], ['gas', 'Gas'], ['none', 'None']]} />
      <h3>Insulation</h3>
      <Choice label="Insulation" value={van.insulation} onChange={(insulation) => set({ insulation })} options={[['good', 'Good'], ['average', 'Average'], ['poor', 'Little']]} />
      <Switch label="Cooks with gas" on={van.cooksWithGas} onChange={(cooksWithGas) => set({ cooksWithGas })} />
      <Switch label="Fridge runs on gas" hint="Absorption fridge, common in motorhomes" on={van.gasFridge} onChange={(gasFridge) => set({ gasFridge })} />
      <NumberField label="Gas on board" unit="kg" max={100} value={van.gasKg} onChange={(gasKg) => set({ gasKg })} hint="A litre of LPG in a fixed tank is about half a kilogram" />
    </Section>
  )
}

function Drive({ van }: { van: Van }) {
  return (
    <Section title="Fuel" note={`${van.consumption} ${van.fuel === 'electric' ? 'kWh' : 'l'} per 100 km`}>
      <Choice label="Fuel" value={van.fuel} onChange={(fuel) => set({ fuel })} options={[['diesel', 'Diesel'], ['petrol', 'Petrol'], ['electric', 'Electric']]} />
      <div className="fields">
        <NumberField label="Consumption" unit={van.fuel === 'electric' ? 'kWh' : 'l'} max={80} value={van.consumption} onChange={(consumption) => set({ consumption })} hint="Per 100 km" />
        <NumberField label="Price" unit="€" max={10} value={van.fuelPrice} onChange={(fuelPrice) => set({ fuelPrice })} hint={van.fuel === 'electric' ? 'Per kWh' : 'Per litre'} />
        {van.fuel !== 'electric' && <NumberField label="Tank" unit="l" max={500} value={van.fuelTank} onChange={(fuelTank) => set({ fuelTank })} />}
      </div>
    </Section>
  )
}

function Weight({ van }: { van: Van }) {
  const levels = useSaved((s) => s.levels)
  const { parts, total, left } = load(van, levels)
  const names: Record<keyof typeof parts, string> = { people: van.people === 1 ? 'One person' : `${van.people} people`, water: 'Water in all tanks', gas: 'Gas with bottles', luggage: 'Luggage', bikes: 'Bikes and rack' }
  return (
    <Section title="Weight" note={left >= 0 ? `${count(left)} kg to spare` : `${count(-left)} kg too much`}>
      <p className={left < 0 ? 'bad' : ''}>
        <strong>{count(total)} kg</strong> of {count(van.maxMass)} kg allowed. {left < 0 ? 'Leave something at home or drain the water before you drive.' : left < 100 ? 'That is close. Weigh the loaded van once on a public scale.' : ''}
      </p>
      <div className={left < 0 ? 'meter over' : 'meter'} role="img" aria-label={`${percent(total / van.maxMass)} of the allowed weight`}><span style={{ width: `${Math.min(100, (total / van.maxMass) * 100)}%` }} /></div>
      <table className="plain">
        <tbody>
          <tr><th scope="row">Van, weighed empty</th><td>{count(van.emptyMass)} kg</td></tr>
          {(Object.keys(parts) as (keyof typeof parts)[]).filter((k) => parts[k] > 0).map((k) => <tr key={k}><th scope="row">{names[k]}</th><td>{count(parts[k])} kg</td></tr>)}
        </tbody>
      </table>
      <div className="fields">
        <NumberField label="Allowed weight" unit="kg" min={1000} max={12000} value={van.maxMass} onChange={(maxMass) => set({ maxMass })} hint="Registration document, field F.1 or F.2" />
        <NumberField label="Empty weight" unit="kg" min={800} max={10000} value={van.emptyMass} onChange={(emptyMass) => set({ emptyMass })} hint="From a scale: full fuel tank, nobody and no water on board" />
        <NumberField label="Luggage and food" unit="kg" max={3000} value={van.luggageKg} onChange={(luggageKg) => set({ luggageKg })} />
        <NumberField label="Bikes and rack" unit="kg" max={400} value={van.bikesKg} onChange={(bikesKg) => set({ bikesKg })} />
      </div>
    </Section>
  )
}

function Wiring() {
  const [watts, setWatts] = useState(120)
  const [volts, setVolts] = useState<12 | 24>(12)
  const [length, setLength] = useState(3)
  const r = wire(watts, volts, length)
  return (
    <Section title="Which cable, which fuse?">
      <div className="fields">
        <NumberField label="Device" unit="W" min={1} max={6000} value={watts} onChange={setWatts} />
        <NumberField label="Distance from the battery" unit="m" min={0.2} max={30} value={length} onChange={setLength} hint="One way" />
      </div>
      <Choice label="Voltage" value={volts} onChange={setVolts} options={[[12, '12 V'], [24, '24 V']]} />
      {r.cable && r.fuse ? (
        <>
          <p className="hero-number">{r.cable} mm² cable, {r.fuse} A fuse</p>
          <p>{r.amps.toFixed(1)} A flow, and {r.loss!.toFixed(2)} V get lost on the way. {r.longCable ? 'The distance decides here, not the heat.' : ''}</p>
        </>
      ) : (
        <p className="bad">Too much for one cable. Move the device closer to the battery, or use 24 V.</p>
      )}
      <p className="note">
        Fuse close to the battery, copper cable with fine strands. The rule is 3 A per mm² and at most 2.5 % loss, after <a href="https://www.victronenergy.com/media/pg/The_Wiring_Unlimited_book/en/dc-wiring.html" target="_blank" rel="noreferrer">Wiring Unlimited by Victron</a>. It does not replace an electrician.
      </p>
    </Section>
  )
}

function Checklists() {
  const checks = useSaved((s) => s.checks)
  const put = (id: string, items: string[]) => saved.set((s) => ({ checks: { ...s.checks, [id]: items } }))
  return (
    <>
      {CHECKLISTS.map((l) => {
        const done = checks[l.id] ?? []
        return (
          <Section key={l.id} title={l.title} note={`${done.length} of ${l.items.length}`}>
            <ul className="devices">
              {l.items.map((x) => (
                <li key={x}>
                  <label className="check">
                    <input type="checkbox" checked={done.includes(x)} onChange={(e) => put(l.id, e.target.checked ? [...done, x] : done.filter((y) => y !== x))} />
                    <span>{x}</span>
                  </label>
                </li>
              ))}
            </ul>
            {done.length > 0 && <button type="button" className="text-button" onClick={() => put(l.id, [])}><RotateCcw size={16} aria-hidden="true" /> Start again</button>}
          </Section>
        )
      })}
    </>
  )
}

export function VanScreen() {
  const van = useSaved((s) => s.van)
  const chosen = useSaved((s) => s.vanChosen)
  const full = autonomy(van)
  const scale = Math.min(0.62, (Math.min(innerWidth, 440) - 40) / (van.length + 90))
  return (
    <div className="van-screen">
      <div className="van-head">
        <h1>{van.name || 'My van'}</h1>
        <HeightSign cm={van.height} size={62} />
      </div>
      <VanDrawing van={van} scale={scale} labels />
      {!chosen && <p className="note">These are typical numbers for a 6 m panel van. Pick yours below, then correct the height.</p>}
      <div className="choice wrap" role="radiogroup" aria-label="Kind of van">
        {PRESETS.map((p) => (
          <button
            key={p.id} type="button" role="radio" aria-checked={van.preset === p.id}
            onClick={() => saved.set((s) => ({ van: vanFrom(p.id, { name: s.van.name, people: s.van.people, luggageKg: s.van.luggageKg, bikesKg: s.van.bikesKg }), vanChosen: true }))}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="fields">
        <div className="field">
          <label htmlFor="van-name">Name of the van</label>
          <input id="van-name" value={van.name} maxLength={30} placeholder="My van" onChange={(e) => set({ name: e.target.value })} />
        </div>
        <NumberField label="People on board" unit="" min={1} max={9} value={van.people} onChange={(people) => set({ people: Math.round(people) })} />
      </div>
      <section className="block">
        <h2>Full tanks last</h2>
        <dl className="facts-row">
          {full.slice(0, 4).map((r) => <div key={r.id}><dt>{RESOURCE_WORDS[r.id].name}</dt><dd>{days(r.days * 24)}</dd></div>)}
        </dl>
        <p className="note">The battery is counted without sun. Open a place on the map to get the answer for its real forecast.</p>
      </section>
      <Size van={van} />
      <Section title="What is in the tanks now"><LevelSliders /></Section>
      <Power van={van} />
      <Water van={van} />
      <Heat van={van} />
      <Drive van={van} />
      <Weight van={van} />
      <h2 className="group">Tools</h2>
      <Wiring />
      <Checklists />
    </div>
  )
}
