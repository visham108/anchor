import { expect, test } from '@playwright/test'

/**
 * Marking a day as entered. Made-up days only. The clock is pinned to
 * Thursday 10 December 2026.
 */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

test('a past day is marked without unlocking it, and the mark stays and comes off', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  await page.getByRole('button', { name: 'Mark as entered' }).click()
  const on = page.getByRole('button', { name: 'Everything entered' })
  await expect(on).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lock this day' })).toHaveAttribute('aria-pressed', 'true')

  await page.waitForTimeout(900)
  await page.reload()
  await expect(on).toBeVisible()
  await on.click()
  await expect(page.getByRole('button', { name: 'Mark as entered' })).toBeVisible()
})

test('days missed since the first mark are named, and lead to their page', async ({ page }) => {
  await page.goto('/#/day/2026-12-10')
  await expect(page.getByRole('button', { name: 'Mark as entered' })).toBeVisible()
  await expect(page.locator('.unmarked')).toHaveCount(0)

  await page.goto('/#/day/2026-12-07')
  await page.getByRole('button', { name: 'Mark as entered' }).click()
  await expect(page.locator('.unmarked a')).toHaveCount(2)
  await page.locator('.unmarked a').last().click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('8 December')
  await page.getByRole('button', { name: 'Mark as entered' }).click()
  // The day on screen is not named in its own line.
  await expect(page.locator('.unmarked a')).toHaveCount(1)
  await page.locator('.unmarked a').click()
  await page.getByRole('button', { name: 'Mark as entered' }).click()
  await expect(page.locator('.unmarked')).toHaveCount(0)
})

test('Home ticks the marked days in the week', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  await page.getByRole('button', { name: 'Mark as entered' }).click()
  await page.waitForTimeout(900)
  await page.goto('/#/')
  await expect(page.locator('.wd', { hasText: 'everything entered' })).toHaveCount(1)
  await expect(page.locator('.weekKey')).toContainText('Everything entered')
})
