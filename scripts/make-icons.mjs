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
 * A maskable icon is cropped to whatever shape the platform likes, and only
 * the middle circle — 80% of the width — is promised to survive. The mark
 * already sits inside it; it is drawn a little smaller still, so the beads
 * at the tips of the arms keep clear of a tight circular crop.
 */
function maskable(svg) {
  return svg.replace('<g id="mark" fill="none">', '<g id="mark" fill="none" transform="translate(40.96 40.96) scale(0.84)">')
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
