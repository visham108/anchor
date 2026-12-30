import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

/**
 * A Journey history brought across, through the real screens, from made-up
 * exports written by scripts/make-journey-fixtures.py: three entries, three
 * photos, a place and weather on two of them.
 */

const ZIP = fileURLToPath(new URL('../fixtures/journey-sample.zip', import.meta.url))
const PDF = fileURLToPath(new URL('../fixtures/journey-sample.pdf', import.meta.url))

async function bring(page: Page, file: string) {
  await page.goto('/#/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  await page.getByLabel('A file to bring in').setInputFiles(file)
  await expect(page.locator('.prev')).toBeVisible({ timeout: 30_000 })
}

async function journal(page: Page) {
  await page.goto('/#/journal')
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
}

test('a Journey ZIP brings notes with their photos, place, weather and tags', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  await bring(page, ZIP)
  await expect(page.locator('.prev h4')).toHaveText('journey-sample.zip is a Journey export')
  await expect(page.locator('.prev .big')).toHaveText('It adds 3 notes, with 3 photos.')
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText('Brought in your Journey export')).toBeVisible()

  await journal(page)
  await expect(page.locator('.pageHead .sub')).toContainText('3 notes')
  const lake = page.locator('.jcard', { hasText: 'walked to the lake' })
  await expect(lake.locator('.jwhere')).toHaveText(/Lakeside Road, Sample Town\s*18 °C, light mist/)
  await expect(lake).toHaveClass(/pin/)
  await expect(lake.locator('.jtags')).toHaveText('#morning#lake')
  // The tags are shown once, under the note, not again as its last line.
  await expect(lake.locator('.jbody')).toHaveText('Woke before the bell and walked to the lake.\n\nThe water was very still & grey.')

  // The list shows small copies, made on this device.
  const garden = page.locator('.jcard', { hasText: 'Garden after the rain' })
  const thumbs = garden.locator('.jphotos .ph img')
  await expect(thumbs).toHaveCount(2)
  await expect.poll(() => thumbs.first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  expect(await thumbs.first().evaluate((i: HTMLImageElement) => Math.max(i.naturalWidth, i.naturalHeight))).toBeLessThanOrEqual(720)

  // Opening one shows the original, at its full size, and steps to the next.
  await garden.getByRole('button', { name: /Open photo 1 of 2/ }).click()
  const box = page.getByRole('dialog', { name: /Photo 1 of 2/ })
  await expect(box).toBeVisible()
  const full = box.locator('.lbImg img')
  await expect.poll(() => full.evaluate((i: HTMLImageElement) => i.naturalHeight)).toBe(1600)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('dialog', { name: /Photo 2 of 2/ })).toBeVisible()
  await expect.poll(() => page.locator('.lightbox .lbImg img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1600)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Tags, text, place and weather are all found by the search.
  const search = page.getByLabel('Search the journal')
  for (const [query, hit] of [
    ['gratitude', 'Three things from today'],
    ['kichri', 'Three things from today'],
    ['sample town', 'walked to the lake'],
    ['broken clouds', 'Garden after the rain'],
  ] as const) {
    await search.fill(query)
    await expect(page.locator('.jcard')).toHaveCount(1)
    await expect(page.locator('.jcard')).toContainText(hit)
  }
  await search.fill('')

  // The photos are still there after the app is opened again.
  await page.reload()
  await expect(page.locator('.jcard', { hasText: 'Garden after the rain' }).locator('.jphotos .ph img')).toHaveCount(2)

  // Bringing the same file in again changes nothing that was not asked for.
  await bring(page, ZIP)
  await expect(page.locator('.prev .big')).toHaveText('It brings 3 notes brought in before up to date, with 3 photos.')
  await page.getByRole('button', { name: 'Leave it' }).click()

  expect(errors).toEqual([])
})

test('a Journey PDF brings the notes, and the ZIP afterwards replaces them with the originals', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  await bring(page, PDF)
  await expect(page.locator('.prev h4')).toHaveText('journey-sample.pdf is a Journey export')
  await expect(page.locator('.prev .big')).toHaveText('It adds 3 notes, with 3 photos.')
  await expect(page.locator('.prev')).toContainText('A PDF holds its photos at the size they were printed.')
  await page.getByRole('button', { name: 'Bring it in' }).click()

  await journal(page)
  const list = page.locator('.jcard', { hasText: 'Three things from today' })
  await expect(list.locator('.jbody')).toHaveText(/Three things from today:\s+1\. Finished the long chapter\s+2\. Called home\s+3\. Cooked kichri for six/)
  const garden = page.locator('.jcard', { hasText: 'Garden after the rain' })
  await expect(garden.locator('.jwhere')).toHaveText(/Hill Station\s*21 °C/)
  await expect(garden.locator('.jphotos .ph img')).toHaveCount(2)

  // The ZIP holds the same entries, newer: they are replaced, not doubled.
  await bring(page, ZIP)
  await expect(page.locator('.prev .big')).toHaveText('It brings 3 notes brought in before up to date, with 3 photos.')
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await journal(page)
  await expect(page.locator('.pageHead .sub')).toContainText('3 notes')
  await expect(garden.locator('.jwhere')).toHaveText(/Hill Station\s*21 °C, broken clouds/)
  await garden.getByRole('button', { name: /Open photo 1 of 2/ }).click()
  await expect.poll(() => page.locator('.lightbox .lbImg img').evaluate((i: HTMLImageElement) => i.naturalHeight)).toBe(1600)

  expect(errors).toEqual([])
})

test('a ZIP that is not from Journey is named as such', async ({ page }) => {
  await page.goto('/#/settings')
  // A ZIP holding one text file: PK header, made by hand so no fixture is needed.
  const { zipSync, strToU8 } = await import('fflate')
  const buffer = Buffer.from(zipSync({ 'notes.txt': strToU8('hello') }))
  await page.getByLabel('A file to bring in').setInputFiles({ name: 'other.zip', mimeType: 'application/zip', buffer })
  await expect(page.getByRole('alert')).toHaveText(/other\.zip is a ZIP, but not a Journey export/)
})

test('the journal runs either way, and a stretch of it is one tap away', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 13, 10, 0))
  await bring(page, ZIP)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText('Brought in your Journey export')).toBeVisible()
  await journal(page)

  const days = page.locator('.jday .when')
  const order = page.getByRole('group', { name: 'Order of notes' })
  const picks = page.getByRole('group', { name: 'Which stretch of the journal' })
  const pick = (name: string) => picks.getByRole('button', { name: new RegExp(`^${name}`) })

  // Newest first by default.
  await expect(order.getByRole('button', { name: 'Newest first' })).toHaveAttribute('aria-pressed', 'true')
  await expect(days.first()).toContainText('1 Dec')

  // Oldest first, and it is remembered.
  await order.getByRole('button', { name: 'Oldest first' }).click()
  await expect(days.first()).toContainText('2 Nov')
  await expect(days.last()).toContainText('1 Dec')
  await page.reload()
  await expect(page.locator('.jday .when').first()).toContainText('2 Nov')
  await expect(order.getByRole('button', { name: 'Oldest first' })).toHaveAttribute('aria-pressed', 'true')

  // The dates are folded, and say what they are set to.
  const dates = page.locator('.dateFold > summary')
  await expect(dates).toHaveText('Dates: Any time')
  await expect(pick('Any time')).toBeHidden()
  await dates.click()

  // Each stretch says how many notes it holds.
  await expect(pick('Any time')).toHaveText(/Any time\s*3/)
  await expect(pick('Past 7 days')).toHaveText(/0$/)
  await expect(pick('Past 30 days')).toHaveText(/2$/)
  await expect(pick('2026')).toHaveText(/2026\s*3/)

  await pick('Past 30 days').click()
  await expect(pick('Past 30 days')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.jcard')).toHaveCount(2)
  await expect(page.getByLabel('From date')).toHaveValue('2026-11-13')
  await expect(page.getByText('2 of 3 shown')).toBeVisible()
  // Folded again, a filter left on is still in sight.
  await dates.click()
  await expect(page.getByLabel('From date')).toBeHidden()
  await expect(dates).toHaveText('Dates: Past 30 days')
  await expect(page.getByText('2 of 3 shown')).toBeVisible()
  await dates.click()

  // Typing a date of one's own unlights the pick.
  await page.getByLabel('From date').fill('2026-11-25')
  await expect(pick('Past 30 days')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.jcard')).toHaveCount(1)

  // On this day: nothing on 13 December in any year.
  await pick('On this day').click()
  await expect(page.getByLabel('From date')).toHaveValue('')
  await expect(page.locator('.jcard')).toHaveCount(0)

  await pick('Any time').click()
  await expect(pick('Any time')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.jcard')).toHaveCount(3)
})
