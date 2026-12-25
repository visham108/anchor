import { expect, test } from '@playwright/test'
import { unfold } from './fold'

/** − and + beside a box's number: five minutes a press, a round for japa. */

const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
  await page.goto('/#/day/2026-12-10')
  await unfold(page)
})

test('plus carries on past the end of the slider, and minus comes back', async ({ page }) => {
  const row = page.getByRole('listitem').filter({ hasText: 'Reading' })
  const field = row.getByLabel('Reading minutes')
  const more = row.getByRole('button', { name: '5 minutes more, Reading' })
  const less = row.getByRole('button', { name: '5 minutes less, Reading' })

  await expect(less).toBeDisabled()

  // The slider's far end is 45, half as far again as the minimum of 30.
  const thread = (await row.locator('.thread').boundingBox())!
  await row.locator('.thread').click({ position: { x: thread.width - 1, y: thread.height / 2 } })
  await expect(field).toHaveValue('45')

  await more.click()
  await more.click()
  await more.click()
  await expect(field).toHaveValue('60')
  await expect(row).toContainText('Minimum met, 30m beyond')
  await less.click()
  await expect(field).toHaveValue('55')

  await page.waitForTimeout(900)
  await page.reload()
  await unfold(page)
  await expect(field).toHaveValue('55')
})

test('they stop at nothing and at the most a box can hold', async ({ page }) => {
  const field = page.getByLabel('Reading minutes')
  await field.fill('3')
  await page.getByRole('button', { name: '5 minutes less, Reading' }).click()
  await expect(field).toHaveValue('0')
  await field.fill('895')
  const more = page.getByRole('button', { name: '5 minutes more, Reading' })
  await more.click()
  await expect(field).toHaveValue('900')
  await expect(more).toBeDisabled()
})

test('japa moves by a round, and the round count moves with it', async ({ page }) => {
  const row = page.getByRole('listitem').filter({ hasText: 'Japa' })
  await page.getByLabel('Japa rounds').fill('16')
  await row.getByRole('button', { name: '1 round more, Japa' }).click()
  await expect(page.getByLabel('Japa rounds')).toHaveValue('17')
  await expect(row.getByLabel('Japa minutes')).toHaveValue('127.5')
  await row.getByRole('button', { name: '1 round less, Japa' }).click()
  await expect(page.getByLabel('Japa rounds')).toHaveValue('16')
})

test('a locked day does not move, and the slider keeps its length as the status changes', async ({ page }) => {
  const thread = page.getByRole('listitem').filter({ hasText: 'Reading' }).locator('.thread')
  const before = (await thread.boundingBox())!.width
  await page.getByLabel('Reading minutes').fill('75')
  await expect(page.getByRole('listitem').filter({ hasText: 'Reading' })).toContainText('beyond')
  expect((await thread.boundingBox())!.width).toBeCloseTo(before, 0)

  await page.getByRole('button', { name: 'Lock this day' }).click()
  await expect(page.getByRole('button', { name: '5 minutes more, Reading' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '5 minutes less, Reading' })).toBeDisabled()
})
