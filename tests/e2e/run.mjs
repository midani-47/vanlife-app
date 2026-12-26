/**
 * Clicks through the built app the way a person would.
 *
 *   npm run build
 *   npm run test:e2e                      in the installed Chrome
 *   npx playwright-core install webkit
 *   npm run test:e2e -- webkit            in the engine of Safari; the same works with firefox
 *
 * If a step fails, a picture of the screen is kept in test-results/.
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, rm } from 'node:fs/promises'
import * as engines from 'playwright-core'
import { HOME, startWorld } from './world.mjs'

const engine = process.argv[2] ?? 'chromium'
const world = await startWorld()
await rm('test-results', { recursive: true, force: true })
const browser = await engines[engine].launch(engine === 'chromium' ? { channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] } : {})

const problems = [] // errors that the pages report themselves
let quiet = false // while something is broken on purpose, errors are expected

/** A phone with its own memory. */
async function phone(more = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: engine !== 'firefox', hasTouch: true, locale: 'en-GB', timezoneId: 'Europe/Vienna', serviceWorkers: 'block',
    geolocation: { latitude: HOME.lat, longitude: HOME.lon }, permissions: engine === 'chromium' ? ['geolocation', 'clipboard-write'] : ['geolocation'], ...more,
  })
  // Two addresses are not taken from config.json while the app runs: the relief, and the early call to the map server.
  await context.route('https://s3.amazonaws.com/**', (r) => r.fulfill({ status: 204 }))
  await context.route('https://tiles.openfreemap.org/**', (r) => r.fulfill({ json: {} }))
  context.setDefaultTimeout(12_000)
  const page = await context.newPage()
  page.on('pageerror', (e) => !quiet && problems.push(`${e.message} ${(e.stack ?? '').split('\n')[1] ?? ''}`))
  page.on('console', (m) => {
    // Safari does not know this setting for the keyboard of phones, and says so.
    if (m.type() === 'error' && !quiet && !m.text().includes('interactive-widget')) problems.push(m.text())
  })
  await page.goto(world.address)
  return page
}

const steps = []
let failed = 0
async function step(name, page, run) {
  try {
    await run()
    steps.push(`  ok      ${name}`)
  } catch (e) {
    failed++
    steps.push(`  FAILED  ${name}\n          ${String(e.message).split('\n').slice(0, 6).join('\n          ')}`)
    await mkdir('test-results', { recursive: true })
    await page.screenshot({ path: `test-results/${failed}.png` }).catch(() => undefined)
  }
}
const see = (page, text) => page.getByText(text).first().waitFor()
const gone = (page, text) => page.getByText(text).first().waitFor({ state: 'hidden' })
const press = (page, name, role = 'button') => page.getByRole(role, { name }).first().click()
const open = (page, hash) => page.evaluate((h) => { location.hash = h }, hash)
const download = async (page, name) => {
  const [file] = await Promise.all([page.waitForEvent('download'), press(page, name)])
  return readFile(await file.path(), 'utf8')
}

const p = await phone()

await step('the first visit asks for the van', p, async () => {
  await see(p, 'Where can I sleep tonight, and how long can I stay?')
  await press(p, /Panel van, 6 m/)
  await gone(p, 'Where can I sleep tonight, and how long can I stay?')
})
await step('a choice survives closing the app right after it', p, async () => {
  await p.reload()
  await see(p, /for a van 2\.65 m high/)
})
await step('places near me, without the ones that are too low', p, async () => {
  await press(p, 'Show where I am')
  await see(p, 'Stellplatz am See')
  await see(p, 'Camping Bergblick')
  assert.equal(await p.getByText('Parkdeck Mitte').count(), 0)
  await press(p, 'Fits my van')
  await see(p, 'Parkdeck Mitte')
  await press(p, 'Fits my van')
  await gone(p, 'Parkdeck Mitte')
})
await step('the same places are there after a reload', p, async () => {
  await p.waitForTimeout(2500) // the map is still flying there
  await p.reload()
  await see(p, 'Stellplatz am See')
  await see(p, 'Camping Bergblick')
})
await step('the filter for free places', p, async () => {
  await press(p, 'Free')
  await gone(p, 'Camping Bergblick')
  await see(p, 'Stellplatz am See')
  await press(p, 'Free')
})
await step('a place with its price, forecast, services and national rule', p, async () => {
  await press(p, /Stellplatz am See/, 'link')
  await see(p, 'Free of charge')
  await see(p, 'How long can you stay?')
  await see(p, 'Tonight')
  await see(p, 'Dump station')
  await see(p, /Austria: decided locally/)
})
await step('a trip with a route and a bridge that is too low', p, async () => {
  await press(p, 'Add to trip')
  await open(p, '#/trip')
  await press(p, 'Add a stop')
  await p.getByLabel('Add a town, address or coordinates').fill('Seest')
  await press(p, /Seestadt/)
  await see(p, /Too low for you at km \d+: 2\.5 m/)
  await see(p, /Arrive .+, \d\d:\d\d/)
})
await step('the bridge is no problem for a small van', p, async () => {
  await open(p, '#/van')
  await p.locator('summary', { hasText: 'Size' }).click()
  await p.getByLabel('Height', { exact: true }).fill('190')
  await open(p, '#/trip')
  await see(p, /at the wheel/)
  await p.waitForTimeout(400)
  assert.equal(await p.getByText(/Too low for you/).count(), 0)
})
await step('the GPX file has the stops and the line', p, async () => {
  const gpx = await download(p, 'GPX file')
  assert.equal(gpx.match(/<wpt /g)?.length, 2)
  assert.ok(gpx.match(/<trkpt /g)?.length >= 2)
})
await step('a trip can be sent as a link', p, async () => {
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    // Safari does not let a test read the clipboard, so the page itself notes what it copies.
    const write = navigator.clipboard.writeText.bind(navigator.clipboard)
    navigator.clipboard.writeText = (text) => { window.copied = text; return write(text) }
  })
  await press(p, 'Send to someone')
  await see(p, 'Link copied')
  const address = await p.evaluate(() => window.copied)
  const friend = await phone()
  await friend.goto(address)
  await see(friend, 'Somebody shared this trip with you')
  await press(friend, 'Open as my trip')
  await see(friend, 'Seestadt')
  await see(friend, /at the wheel/)
  await friend.context().close()
})
const planner = await phone()
await step('the example shows what the planner does', planner, async () => {
  await open(planner, '#/trip')
  await press(planner, 'Show me an example')
  await see(planner, 'Rovinj')
  await see(planner, /at the wheel/)
})
await step('a town found on the map becomes a stop', planner, async () => {
  await press(planner, 'Search another place')
  await planner.getByLabel('Search a town, street or coordinates').fill('Seest')
  await press(planner, /Seestadt/)
  await press(planner, 'Add to trip')
  await planner.locator('.road').getByText('Seestadt').waitFor()
})
await planner.context().close()
await step('the rules of a country with their sources', p, async () => {
  await open(p, '#/rules')
  await press(p, 'Austria', 'link')
  await see(p, 'Österreich')
  await see(p, 'Where this comes from')
  assert.ok((await p.locator('.sources a').count()) > 0)
})
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
await step('the journal keeps words and photos after a reload', p, async () => {
  await open(p, '#/journal')
  await press(p, 'New entry')
  await p.getByLabel('Title').fill('First night')
  await p.getByLabel('Text').fill('Quiet, with a view of the lake.')
  await p.locator('input[type=file]').setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: DOT })
  await p.locator('.photo img').waitFor()
  await p.waitForTimeout(600) // it is written with a short delay
  await p.reload()
  await open(p, '#/journal')
  await see(p, 'First night')
  await p.locator('.photo img').first().waitFor()
})
await step('a page for friends has the chosen entries and a map', p, async () => {
  await press(p, /First night/, 'link')
  await press(p, 'I am here now')
  await p.locator('.entry-place .town').waitFor()
  await open(p, '#/journal')
  await press(p, 'New entry')
  await p.getByLabel('Title').fill('Only for me')
  await open(p, '#/journal')
  await press(p, 'Make a page for friends', 'link')
  await p.getByLabel(/Only for me/).uncheck()
  await press(p, 'Look at the page (1 entry)')
  const page = p.frameLocator('dialog iframe')
  await page.getByText('First night').waitFor()
  await page.locator('.photos img').waitFor()
  await page.getByRole('img', { name: /Map of the journey: 1 / }).waitFor()
  const text = await download(p, 'Save')
  assert.ok(text.includes('First night') && !text.includes('Only for me'))
  await press(p, 'Close')
  await gone(p, 'Save')
})
await step('a copy of everything opens on another device', p, async () => {
  await open(p, '#/more')
  await p.locator('summary', { hasText: 'Move to another device' }).click()
  const backup = await download(p, 'Save to a file')
  const other = await phone()
  other.on('dialog', (d) => void d.accept())
  await open(other, '#/more')
  await other.locator('summary', { hasText: 'Move to another device' }).click()
  await other.locator('input[type=file]').setInputFiles({ name: 'vanlife.json', mimeType: 'application/json', buffer: Buffer.from(backup) })
  await see(other, 'Everything is back.')
  await open(other, '#/journal')
  await see(other, 'First night')
  await other.locator('.photo img').first().waitFor()
  await open(other, '#/trip')
  await see(other, 'Seestadt')
  await other.context().close()
})
await step('two open windows do not overwrite each other', p, async () => {
  const second = await p.context().newPage()
  await second.goto(world.address + '#/journal')
  await press(second, 'New entry')
  await second.getByLabel('Title').fill('From the second window')
  await second.waitForTimeout(300)
  await open(p, '#/van')
  await p.locator('summary', { hasText: 'Size' }).click()
  await p.getByLabel('Length', { exact: true }).fill('541')
  await p.waitForTimeout(300)
  await second.close()
  await p.reload()
  await open(p, '#/journal')
  await see(p, 'From the second window')
  await see(p, 'First night')
})
await step('nothing is wider than a small phone', p, async () => {
  await p.setViewportSize({ width: 360, height: 700 })
  for (const hash of ['#/', '#/trip', '#/van', '#/rules', '#/rules/AT', '#/journal', '#/journal/story', '#/more', '#/more/about', '#/place/n1/47.80000,13.04500']) {
    await open(p, hash)
    await p.waitForTimeout(500)
    const wide = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.sheet-body, .page')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className || e.tagName} ${e.scrollWidth} > ${e.clientWidth}`))
    assert.deepEqual(wide, [], hash)
  }
})
await p.context().close()

const broken = await phone()
quiet = true
await step('a screen that fails leaves the others alone', broken, async () => {
  await broken.evaluate(() => { Intl.DateTimeFormat = () => { throw new Error('broken on purpose') } })
  await open(broken, '#/place/n1/47.80000,13.04500')
  await see(broken, 'This screen did not open')
  await open(broken, '#/van')
  await see(broken, 'My van')
})
await step('a browser that is too old gets a sentence', broken, async () => {
  await broken.route(/assets\/index-.*\.js/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'a language from the future' }))
  await broken.goto(world.address)
  await see(broken, /This browser may be too old/)
})
await broken.context().close()
quiet = false

// From here on the app keeps itself on the phone, with a service worker.
const o = await phone({ serviceWorkers: 'allow' })
await step('a new version is offered and used', o, async () => {
  await press(o, /Panel van, 6 m/)
  await press(o, 'Show where I am')
  await see(o, 'Stellplatz am See')
  await o.waitForFunction(() => navigator.serviceWorker.controller !== null)
  world.renew()
  await o.reload() // the browser starts to fetch the new version before the page listens
  await see(o, 'A new version is ready.')
  await o.reload() // not used yet, so the next visit offers it again
  await see(o, 'A new version is ready.')
  await Promise.all([o.waitForEvent('load'), press(o, 'Use it')])
  await see(o, 'Stellplatz am See')
  assert.deepEqual(await o.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('shell-'))), ['shell-next'])
})
// Last, because the server is switched off for it.
await step('it opens without a connection', o, async () => {
  await o.waitForTimeout(2500) // the map is still flying there
  await o.reload() // now everything comes through the service worker once
  await see(o, 'Stellplatz am See')
  await o.waitForTimeout(800)
  quiet = true
  await world.stop()
  await o.reload()
  await see(o, 'Stellplatz am See')
  await open(o, '#/rules/AT')
  await see(o, 'Österreich')
  await open(o, '#/place/n1/47.80000,13.04500')
  await see(o, /without sun and without heating, because there is no forecast/)
})
await browser.close()

console.log(steps.join('\n'))
if (problems.length) console.log('\nErrors reported by the pages:\n  ' + [...new Set(problems)].join('\n  '))
if (failed || problems.length) process.exit(1)
console.log(`\nAll ${steps.length} steps passed.`)
