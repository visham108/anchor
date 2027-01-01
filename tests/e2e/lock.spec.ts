import { expect, test } from '@playwright/test'
import { unfold } from './fold'

/**
 * Locking a day. Made-up days only. The clock is pinned to Thursday
 * 10 December 2026, so 9 December is a past day and locked on its own.
 */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

test('a past day is locked, opens for one visit, and locks again on leaving', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  await unfold(page, { keepLocked: true })

  const lock = page.getByRole('button', { name: 'Lock this day' })
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.lockLine')).toHaveText('Locked. Each day locks at midnight; tap the lock to change it.')
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('Japa rounds')).toBeDisabled()
  await expect(page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Fitness rest' })).toBeDisabled()

  await lock.click()
  await expect(lock).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.lockLine')).toHaveText('Open for this visit. It locks again when you leave this day.')
  await page.getByLabel('Fitness and yoga minutes', { exact: true }).fill('45')
  await page.waitForTimeout(600)

  // Away to the day before, and back: locked again, with the edit kept.
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('9 December')
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await unfold(page, { keepLocked: true })
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toHaveValue('45')
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toBeDisabled()
})

test('today stays open, locks by hand, and stays locked until unlocked by hand', async ({ page }) => {
  await page.goto('/#/day/2026-12-10')
  await unfold(page, { keepLocked: true })
  const lock = page.getByRole('button', { name: 'Lock this day' })
  await expect(lock).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.lockLine')).toHaveText('')
  await page.getByLabel('Fitness and yoga minutes', { exact: true }).fill('30')

  await lock.click()
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.lockLine')).toHaveText('Locked by you. Tap the lock to unlock it.')
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toBeDisabled()

  await page.waitForTimeout(600)
  await page.reload()
  await unfold(page, { keepLocked: true })
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toHaveValue('30')

  await lock.click()
  await expect(lock).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toBeEnabled()
})
