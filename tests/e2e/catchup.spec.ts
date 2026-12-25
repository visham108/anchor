import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/** A Thursday, pinned: the last seven days are counted from it. */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

async function log(page: Page, date: string, boxes: Record<string, number>) {
  await page.goto(`/#/day/${date}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${Number(date.slice(8))} `)
  await unfold(page)
  for (const [box, minutes] of Object.entries(boxes)) {
    await page.getByLabel(`${box} minutes`).fill(String(minutes))
    await expect(page.getByRole('listitem').filter({ hasText: box }).first()).toContainText(/Minimum met|to go/)
  }
}

const open = (page: Page, over = 7) => page.goto(`/#/insights?lens=catchup&over=${over}`)

test('five days of reading skipped is added up, on a single card', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30 })
  await open(page)

  // Six days are over: one kept, five missed.
  const row = page.locator('.cuRow').filter({ hasText: 'Reading' })
  await expect(row).toContainText('5 of 6 days missed')
  await expect(row).toContainText('30mof 3h 00m')
  await expect(row).toContainText('2h 30mshort')
  await expect(row).toContainText('5missed in a row')
  await expect(page.locator('.ins .card2')).toHaveCount(1)
})

test('the gym stands with the rest, and the lens links nowhere', async ({ page }) => {
  await log(page, '2026-12-04', { Gym: 60 })
  await open(page)
  await expect(page.locator('.cuRow').filter({ hasText: 'Gym' })).toContainText('5missed in a row')
  await expect(page.locator('.ins a')).toHaveCount(0)
})

test('the time in a box is one figure, long days and short together', async ({ page }) => {
  await log(page, '2026-12-04', { Hearing: 200 })
  await open(page)
  const row = page.locator('.cuRow').filter({ hasText: 'Hearing' })
  await expect(row).toContainText('3h 20mof 3h 00m')
  await expect(row).toContainText('—short')
  await expect(row).toContainText('5 of 6 days missed')
})

test('the Day lens says what each box fell short', async ({ page }) => {
  await log(page, '2026-12-09', { Hearing: 20 })
  await page.goto('/#/insights?lens=day&over=7')
  const card = page.locator('.card2').filter({ has: page.getByRole('heading', { name: 'Each box against its minimum' }) })
  await card.getByText('Show the numbers').click()
  await expect(card.getByRole('row', { name: /^Hearing/ })).toContainText('10m')
  await expect(card.getByRole('columnheader', { name: 'Short in all' })).toBeVisible()
})

test('Today says what it can make up, and counts it down', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30 })
  await page.goto('/#/today')
  const make = page.locator('.makeUp')
  await expect(make).toContainText('To make up, from the last 7 days')
  await expect(make.getByRole('button', { name: 'Reading +30m' })).toBeVisible()

  // The chip opens the folded group and lands in the box.
  await make.getByRole('button', { name: /^Reading/ }).click()
  const field = page.getByLabel('Reading minutes')
  await expect(field).toBeFocused()
  const entry = page.locator('.entry').filter({ hasText: 'Reading' })
  await expect(entry).toContainText('30m to go')
  await expect(entry).toContainText('then 30m to make up')
  await field.fill('40')
  await expect(entry).toContainText('10m of 30m made up')
  await expect(make.getByRole('button', { name: 'Reading +20m' })).toBeVisible()
  await field.fill('60')
  await expect(entry).toContainText('30m made up')
  await expect(make.getByRole('button', { name: 'Reading Made up' })).toBeVisible()
})

test('what Today asks for does not hang on the range last looked at, and only today asks', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30 })
  await open(page, 30)
  await expect(page.locator('.cuRow').first()).toBeVisible()
  await page.goto('/#/today')
  await expect(page.locator('.makeUp')).toContainText('from the last 7 days')
  await expect(page.locator('.makeUp')).toContainText('+30m')
  await expect(page.locator('.makeUp a')).toHaveCount(0)
  await page.goto('/#/day/2026-12-09')
  await expect(page.locator('.fold').first()).toBeVisible()
  await expect(page.locator('.makeUp')).toHaveCount(0)
})

test('where the bloops stand leads the list: the run of them, then the days since', async ({ page }) => {
  const bloop = async (date: string) => {
    await page.goto(`/#/day/${date}`)
    await unfold(page)
    await page.getByRole('switch', { name: 'Bloop' }).click()
    await page.waitForTimeout(700)
  }
  await log(page, '2026-12-04', { Reading: 30 })
  await open(page)
  const row = page.locator('.cuRow').first()
  await expect(row).toContainText('7 dayswithout a bloop')
  await bloop('2026-12-05')
  await open(page)
  await expect(row).toContainText('5 dayssince the last bloop')
  await bloop('2026-12-08')
  await bloop('2026-12-09')
  await open(page)
  await expect(row).toContainText('2 daysof bloops in a row')
  await expect(row).toContainText('3 over the last 7 days')
})
