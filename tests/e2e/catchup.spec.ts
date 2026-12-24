import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/** A Thursday, pinned: the plan is dated from today. */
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
const extra = (page: Page) => page.getByRole('group', { name: 'Extra on a work day' })
const pick = (page: Page) => page.getByRole('group', { name: 'Boxes to make up' })

test('five days of reading skipped is added up, and spread over the days ahead', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30 })
  await open(page)

  // Six days are over: one kept, five missed.
  const row = page.locator('.cuRow').filter({ hasText: 'Reading' })
  await expect(row).toContainText('5 of 6 days missed')
  await expect(row).toContainText('30mof 3h 00m')
  await expect(row).toContainText('2h 30mshort')
  await expect(row).toContainText('5missed in a row')
  const owed = await pick(page).getByRole('button', { name: /^Reading/ }).locator('small').innerText()
  await expect(row).toContainText(owed)

  const days = page.locator('.cuDays li')
  await expect(days).toHaveCount(5)
  await expect(days.first()).toContainText('Today')
  await expect(days.first()).toContainText('Reading +30m')
  await expect(days.first()).toContainText('1h 00m in all')
  await expect(page.getByRole('heading', { name: /^All of it can be made up by/ })).toBeVisible()
})

test('the extra a day is yours to set, and is kept', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30 })
  await open(page)
  await extra(page).getByRole('button', { name: '15m' }).click()
  await expect(page.locator('.cuDays li').first()).toContainText('Reading +15m')
  await page.waitForTimeout(900) // the store writes a moment after the keystroke
  await page.reload()
  await expect(extra(page).getByRole('button', { name: '15m' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.cuDays li').first()).toContainText('Reading +15m')
})

test('a box can be taken out of the plan and put back', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30, Hearing: 30 })
  await open(page)
  const plan = page.locator('.cuDays')
  await expect(plan).toContainText('Reading')
  await expect(plan).toContainText('Hearing')
  const reading = pick(page).getByRole('button', { name: /^Reading/ })
  await reading.click()
  await expect(reading).toHaveAttribute('aria-pressed', 'false')
  await expect(plan).not.toContainText('Reading')
  await pick(page).getByRole('button', { name: /^Hearing/ }).click()
  await expect(page.getByRole('heading', { name: 'Choose a box to make up' })).toBeVisible()
  await reading.click()
  await expect(plan).toContainText('Reading')
})

test('the gym stands with the rest but is left out of the plan, and the lens links nowhere', async ({ page }) => {
  await log(page, '2026-12-04', { Gym: 60 })
  await open(page)
  await expect(page.locator('.cuRow').filter({ hasText: 'Gym' })).toContainText('5missed in a row')
  await expect(pick(page)).toHaveCount(0)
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

test('Today shows its share of the plan, counts it down, and links back to it', async ({ page }) => {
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

  await make.getByRole('link', { name: 'See the plan' }).click()
  await expect(page.locator('.cuDays li').first()).toContainText('Reading +30m')
  await expect(page.locator('.cuDays li').first()).toContainText('1h 00m so far')
})

test('Today follows the range and the extra chosen in Catch up, and only today carries it', async ({ page }) => {
  await log(page, '2026-12-04', { Reading: 30 })
  await open(page, 30)
  await extra(page).getByRole('button', { name: '15m' }).click()
  await page.goto('/#/today')
  await expect(page.locator('.makeUp')).toContainText('from the last 30 days')
  await expect(page.locator('.makeUp')).toContainText('+15m')
  await page.goto('/#/day/2026-12-09')
  await expect(page.locator('.fold').first()).toBeVisible()
  await expect(page.locator('.makeUp')).toHaveCount(0)
})
