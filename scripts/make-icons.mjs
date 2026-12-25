/**
 * Draws the app icon (the blue stopover sign with a moon) in all sizes.
 *
 *   node scripts/make-icons.mjs        needs an installed Google Chrome
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const VAN =
  'M2 8.2C2 7 3 6 4.2 6H14v2.600h2.900c.7 0 1.300.3 1.700.9l2.700 3.800c.5.6.7 1.300.7 2.100V17.600h-1.900a2.700 2.700 0 0 1-5.200 0H9.300a2.700 2.700 0 0 1-5.200 0H2z' +
  'M4.300 8.600h4.200v2.900H4.300zM10 8.600h2.300v2.900H10zM15.500 10.300h1.300l2 2.900h-3.300z' +
  'M6.700 15.500a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800zM17.500 15.500a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800z'

/** size of the drawing inside the 512 square, radius of the corners, white line or not */
const icon = ({ scale = 1, radius = 104, line = true }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="#0a5aa8"/>
  ${line ? '<rect x="22" y="22" width="468" height="468" rx="84" fill="none" stroke="#fff" stroke-width="16"/>' : ''}
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <path d="M390 92a62 62 0 1 0 38 96 50 50 0 1 1-38-96z" fill="#ffcb05"/>
    <path d="${VAN}" transform="translate(64 108) scale(16)" fill="#fff" fill-rule="evenodd"/>
  </g>
</svg>
`

mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon.svg', icon({}))
const browser = await chromium.launch({ channel: 'chrome' })
const draw = async (name, size, svg) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true })
  await page.close()
  console.log(name, size)
}
await draw('192', 192, icon({}))
await draw('512', 512, icon({}))
// Phones cut these two into their own shape, so they fill the square and keep the drawing small.
await draw('maskable', 512, icon({ radius: 0, line: false, scale: 0.78 }))
await draw('apple', 180, icon({ radius: 0, line: false, scale: 0.92 }))
await browser.close()
