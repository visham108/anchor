import { expect, test, type Page } from '@playwright/test'
import { signedIn } from './account'
import { unfold } from './fold'

/** The Refresh button. Made-up records only. */
const button = (page: Page) => page.getByRole('button', { name: 'Refresh Anchor' }).locator('visible=true')
const loads = (page: Page) => {
  let n = 0
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) n += 1 })
  return () => n
}

test('a refresh starts the page afresh, stays on it, and keeps what was just entered', async ({ page }) => {
  await page.goto('/#/today')
  await unfold(page)
  await page.evaluate(() => { (window as unknown as { before: boolean }).before = true })
  // Entered and refreshed at once, inside the moment a save waits.
  await page.getByLabel('Reading minutes', { exact: true }).fill('35')
  await button(page).click()
  await expect(page.getByText('Refreshed. Anchor is up to date.')).toBeVisible()
  expect(await page.evaluate(() => 'before' in window)).toBe(false)
  expect(new URL(page.url()).hash).toBe('#/today')
  await unfold(page)
  await expect(page.getByLabel('Reading minutes', { exact: true })).toHaveValue('35')

  // Said once: opening it again some other way says nothing.
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.getByText('Refreshed.')).toHaveCount(0)
})

test('a note half-written is still there after a refresh; files not saved yet hold it back', async ({ page }) => {
  await page.goto('/#/journal')
  const note = page.getByLabel('Write a new note')
  await note.fill('Half a thought')
  await button(page).click()
  await expect(page.getByText('Refreshed. Anchor is up to date.')).toBeVisible()
  await expect(note).toHaveValue('Half a thought')

  await page.locator('.compose input[type=file]').setInputFiles({ name: 'made-up.txt', mimeType: 'text/plain', buffer: Buffer.from('made up') })
  await expect(page.getByText('made-up.txt')).toBeVisible()
  const count = loads(page)
  await button(page).click()
  await expect(page.getByText('Save your note first. A refresh would lose the files you attached to it.')).toBeVisible()
  await expect(button(page)).toBeEnabled()
  await expect(page.getByText('made-up.txt')).toBeVisible()
  expect(count()).toBe(0)
})

test('with no connection it says so and leaves the page alone', async ({ page }) => {
  await page.goto('/#/journal')
  await expect(page.getByLabel('Write a new note')).toBeVisible()
  await page.route('**/version.json*', (r) => r.abort())
  const count = loads(page)
  await button(page).click()
  await expect(page.getByText('Anchor could not be reached, so there is nothing new to bring in.')).toBeVisible()
  await expect(button(page)).toBeEnabled()
  expect(count()).toBe(0)
})

test('signed in, it brings what changed in the account, and owns up when the account is out of reach', async ({ page }) => {
  const acc = await signedIn(page)
  await page.goto('/#/today')
  await unfold(page)
  await page.getByLabel('Fitness and yoga minutes', { exact: true }).fill('20')
  await expect.poll(() => acc.tables.days.length).toBe(1)
  // Logged by a connected AI, on the same day.
  const day = acc.tables.days[0]
  day.log = { ...(day.log as object), read: 1500 }
  day.updated_at = new Date().toISOString()
  await button(page).click()
  await expect(page.getByText('Refreshed. Anchor is up to date.')).toBeVisible()
  await unfold(page)
  await expect(page.getByLabel('Reading minutes', { exact: true })).toHaveValue('25')
  await expect(page.getByLabel('Fitness and yoga minutes', { exact: true })).toHaveValue('20')

  for (const t of ['settings', 'activities', 'days', 'journal_entries']) acc.missing.add(t)
  await button(page).click()
  await expect(page.getByText('Your account could not be reached. This is the copy on this device.')).toBeVisible()
  await unfold(page)
  await expect(page.getByLabel('Reading minutes', { exact: true })).toHaveValue('25')
})
