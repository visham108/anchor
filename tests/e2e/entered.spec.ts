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
  const mark = page.getByRole('button', { name: 'Everything entered' })
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Lock this day' })).toHaveAttribute('aria-pressed', 'true')

  await page.waitForTimeout(900)
  await page.reload()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
})

test('the mark is a symbol beside the lock, and belongs to its own day', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  const mark = page.getByRole('button', { name: 'Everything entered' })
  await expect(mark).toHaveText('')
  const m = (await mark.boundingBox())!
  const l = (await page.getByRole('button', { name: 'Lock this day' }).boundingBox())!
  expect(Math.abs(m.y + m.height / 2 - (l.y + l.height / 2))).toBeLessThan(2)
  expect(m.x).toBeGreaterThanOrEqual(l.x + l.width)
  expect(m.x - (l.x + l.width)).toBeLessThan(16)

  await mark.click()
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('8 December')
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
})

test('the longest date keeps to one line beside both symbols, on a small phone too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/#/day/2026-09-30')
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toContainText('30 September')
  const { lines, over } = await h1.evaluate((h) => ({
    lines: Math.round((h as HTMLElement).offsetHeight / parseFloat(getComputedStyle(h).lineHeight)),
    over: document.documentElement.scrollWidth - innerWidth,
  }))
  expect(lines).toBe(1)
  expect(over).toBe(0)
})

test('Home ticks the marked days in the week', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  await page.getByRole('button', { name: 'Everything entered' }).click()
  await page.waitForTimeout(900)
  await page.goto('/#/')
  await expect(page.locator('.wd', { hasText: 'everything entered' })).toHaveCount(1)
  await expect(page.locator('.weekKey')).toContainText('Everything entered')
})
