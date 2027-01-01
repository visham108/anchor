import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/**
 * Time done in parallel: hearing during the gym. Made-up day only, typed in
 * through Today. The clock is pinned to Thursday 10 December 2026.
 *
 * Hearing 50m and the gym 60m are 1h 50m of boxes. Marked "all of it in
 * parallel", hearing's 50m is counted once, so the time given is 1h 00m,
 * while hearing keeps its 50m for sādhana.
 */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

const entry = (page: Page, name: string) => page.locator('.entry').filter({ has: page.getByLabel(`${name} minutes`, { exact: true }) })

async function logDay(page: Page) {
  await page.goto('/#/day/2026-12-10')
  await unfold(page)
  await page.getByLabel('Hearing minutes', { exact: true }).fill('50')
  await page.getByLabel('Fitness and yoga minutes', { exact: true }).fill('60')
  await page.waitForTimeout(400)
}

test('marking hearing as done during the gym counts it once in the time given, and in full for sādhana', async ({ page }) => {
  await logDay(page)
  const given = page.locator('.statement')
  await expect(given.locator('b')).toHaveText('1h 50m')
  await expect(given.locator('.shared')).toHaveCount(0)

  const hearing = entry(page, 'Hearing')
  const toggle = hearing.getByRole('button', { name: 'In parallel' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')

  const how = hearing.getByRole('group', { name: 'Hearing in parallel' })
  await expect(how).toContainText('It counts in full here and in sādhana, and once in the time given.')
  await expect(how.getByRole('button', { name: 'All of it, 50m' })).toHaveAttribute('aria-pressed', 'true')

  await expect(given.locator('b')).toHaveText('1h 00m')
  await expect(given.locator('.shared')).toHaveText('50m done in parallel, counted once')

  // The immersion card: hearing whole in sādhana, the shared time named once.
  const shared = page.locator('.immShared')
  await expect(shared).toContainText('50m done in parallel (Hearing), counted once: 1h 50m in the boxes, 1h 00m of time given.')

  // Part of it: twenty minutes shared.
  await how.getByRole('button', { name: 'Part of it' }).click()
  const part = how.getByLabel('Hearing minutes in parallel')
  await expect(part).toBeVisible()
  await part.fill('20')
  await expect(given.locator('b')).toHaveText('1h 30m')
  await expect(given.locator('.shared')).toHaveText('20m done in parallel, counted once')

  // Kept across a reload.
  await page.waitForTimeout(700)
  await page.reload()
  await unfold(page)
  await expect(entry(page, 'Hearing').getByRole('button', { name: 'In parallel' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Hearing minutes in parallel')).toHaveValue('20')
  await expect(page.locator('.statement b')).toHaveText('1h 30m')

  // Unmarked, the day is the boxes added up again.
  await entry(page, 'Hearing').getByRole('button', { name: 'In parallel' }).click()
  await expect(page.locator('.statement b')).toHaveText('1h 50m')
  await expect(page.locator('.immShared')).toHaveCount(0)
})

test('shared time can never take the day below its longest box', async ({ page }) => {
  await logDay(page)
  await entry(page, 'Hearing').getByRole('button', { name: 'In parallel' }).click()
  await entry(page, 'Fitness and yoga').getByRole('button', { name: 'In parallel' }).click()
  // Both marked: still the gym's hour, never less.
  await expect(page.locator('.statement b')).toHaveText('1h 00m')
})

test('as many minutes as the box holds is all of it', async ({ page }) => {
  await logDay(page)
  const hearing = entry(page, 'Hearing')
  await hearing.getByRole('button', { name: 'In parallel' }).click()
  const all = hearing.getByRole('button', { name: /^All of it/ })
  const part = hearing.getByRole('button', { name: 'Part of it' })
  const field = page.getByLabel('Hearing minutes in parallel')
  await part.click()
  await expect(field).toHaveValue('25')

  // Typed: it stays a number until you leave it, then it is all of it.
  await field.fill('50')
  await expect(field).toBeFocused()
  await expect(part).toHaveAttribute('aria-pressed', 'true')
  await field.blur()
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await expect(field).toHaveCount(0)

  // And then it follows the box.
  await page.getByLabel('Hearing minutes', { exact: true }).fill('55')
  await expect(all).toHaveText('All of it, 55m')
  await expect(all).toHaveAttribute('aria-pressed', 'true')

  // A box brought down to what was shared is all of it too; from there, part of it is less than the whole.
  await part.click()
  await field.fill('20')
  await field.blur()
  await page.getByLabel('Hearing minutes', { exact: true }).fill('20')
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await part.click()
  await expect(field).toHaveValue('10')
  await expect(part).toHaveAttribute('aria-pressed', 'true')
})
