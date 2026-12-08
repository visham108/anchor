/**
 * Renders the PNG icons from public/icon.svg.
 *
 * Run it after changing the mark: `node scripts/make-icons.mjs`. The PNGs are
 * committed, because a build should not need a browser to produce an icon.
 *
 * Chromium does the rasterising — it is already here for the end-to-end tests,
 * and it renders the SVG exactly as a browser will.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(resolve(root, 'public/icon.svg'), 'utf8')

/**
 * A maskable icon is cropped to whatever shape the platform likes, so the
 * mark is scaled into the middle 80% and the gold frame — which a crop would
 * slice through — is dropped in favour of the plain ground.
 */
function maskable(svg) {
  return svg
    .replace(/\n\s*<!-- Gold leaf[^>]*-->\n\s*<rect x="44"[^/]*\/>/, '')
    .replace('</defs>', '</defs>')
    .replace(/(<rect width="512" height="512" fill="url\(#lamp\)"\/>)/, '$1\n  <g transform="translate(51.2 51.2) scale(0.8)">')
    .replace('</svg>', '  </g>\n</svg>')
}

const targets = [
  { file: 'public/icons/icon-192.png', size: 192, svg: source },
  { file: 'public/icons/icon-512.png', size: 512, svg: source },
  { file: 'public/icons/apple-touch-icon.png', size: 180, svg: source },
  { file: 'public/icons/maskable-512.png', size: 512, svg: maskable(source) },
]

const browser = await chromium.launch({
  executablePath: process.env.ANCHOR_CHROMIUM ?? '/opt/pw-browsers/chromium',
  args: ['--no-sandbox'],
})

mkdirSync(resolve(root, 'public/icons'), { recursive: true })

for (const { file, size, svg } of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(
    `<body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`,
  )
  writeFileSync(resolve(root, file), await page.screenshot({ omitBackground: false }))
  await page.close()
  console.log(`${file} ${size}×${size}`)
}

await browser.close()
