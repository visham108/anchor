import { expect, test, type Page } from '@playwright/test'

/**
 * What a keyboard or a screen reader meets: page titles, the live region,
 * the palette, the notes and the day grid.
 */

async function write(page: Page, body: string) {
  await page.getByLabel('Write a new note').fill(body)
  await page.getByRole('button', { name: 'Save note' }).click()
}

test('every page has its own title', async ({ page }) => {
  await page.goto('/#/')
  await expect(page).toHaveTitle(/^Today, \d{1,2} [A-Z][a-z]+ · Anchor$/)
  await page.goto('/#/day/2026-11-12')
  await expect(page).toHaveTitle(/^12 November( 2026)? · Anchor$/)
  await page.goto('/#/journal')
  await expect(page).toHaveTitle('Journal · Anchor')
  await page.goto('/#/insights')
  await expect(page).toHaveTitle('Insights · Anchor')
  await page.goto('/#/settings')
  await expect(page).toHaveTitle('Settings · Anchor')
})

test('the toast region is there before any toast, so a toast is announced', async ({ page }) => {
  await page.goto('/#/journal')
  const region = page.locator('.toastRegion[role=status]')
  await expect(region).toHaveCount(1)
  await expect(region).toBeEmpty()
  await write(page, 'Heard by a screen reader.')
  await expect(region).toContainText('Note saved')
})

test('a note reads as its text, and a pencil opens it', async ({ page }) => {
  await page.goto('/#/journal')
  await write(page, 'The words themselves.')
  // Not a button: a screen reader reads the note, not "Edit the note…".
  await expect(page.locator('.jcard button.jbody')).toHaveCount(0)
  await expect(page.locator('.jcard .jbody')).toHaveText('The words themselves.')

  const pencil = page.getByRole('button', { name: /^Edit the note written at/ })
  await expect(pencil).toHaveAttribute('aria-expanded', 'false')
  await pencil.click()
  await expect(page.getByLabel('Edit this note')).toBeVisible()
  await expect(pencil).toHaveAttribute('aria-expanded', 'true')
})

test('pinning keeps the button name and does not mark the note edited', async ({ page }) => {
  await page.goto('/#/journal')
  await write(page, 'Pinned, not edited.')
  const pin = page.getByRole('button', { name: /^Pin the note/ })
  await expect(pin).toHaveAttribute('aria-pressed', 'false')
  await pin.click()
  await expect(pin).toHaveAttribute('aria-pressed', 'true')
  // Saves are gathered for 400 ms before they are written.
  await page.waitForTimeout(800)
  await page.reload()
  await expect(page.locator('.jcard.pin')).toHaveCount(1)
  await expect(page.locator('.jcard .meta')).not.toContainText('edited')
})

test('the writing heat map labels Monday, Wednesday and Friday', async ({ page }) => {
  await page.goto('/#/journal')
  await write(page, 'Something to map.')
  const labels = await page.locator('.heatDays span').allTextContents()
  // A blank over the month row, then Mon to Sun with every other one named.
  expect(labels).toEqual(['', 'Mon', '', 'Wed', '', 'Fri', '', 'Sun'])
})

test('searching without accents finds accented words', async ({ page }) => {
  await page.goto('/#/journal')
  await write(page, 'Morning sevā at the temple. #sevā')
  await page.getByLabel('Search the journal').fill('seva')
  await expect(page.locator('.jcard')).toHaveCount(1)
  // The word and its tag are both marked.
  await expect(page.locator('.jbody mark')).toHaveText(['sevā', 'sevā'])
})

test('the palette closes on Escape wherever focus is, and its options are not buttons', async ({ page }) => {
  await page.goto('/#/journal')
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('combobox', { name: 'Type a command, or a date' })
  await expect(box).toBeFocused()
  await expect(page.locator('.palette li button')).toHaveCount(0)
  await expect(page.getByRole('option').first()).toBeVisible()

  // Focus on the dialog itself, not the field.
  await page.locator('.palette .box').evaluate((el: HTMLElement) => {
    el.tabIndex = -1
    el.focus()
  })
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)

  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('option', { name: /Insights/ }).first().click()
  await expect(page).toHaveURL(/#\/insights$/)
})

test('an empty Insights page links to Today and to importing', async ({ page }) => {
  await page.goto('/#/insights')
  const empty = page.locator('.empty')
  await expect(empty.getByRole('link', { name: 'Fill in today' })).toHaveAttribute('href', '#/')
  await empty.getByRole('link', { name: 'bring your history across' }).click()
  await expect(page).toHaveURL(/#\/settings\?go=import$/)
  await expect(page.getByRole('heading', { name: 'Bring your history across' })).toBeFocused()
})

test('the day grid is one tab stop, moves by arrow, and opens on the newest days', async ({ page }) => {
  await page.goto('/#/day/2026-11-12')
  await page.getByLabel('Hearing minutes').fill('30')
  await expect(page.getByRole('listitem').filter({ hasText: 'Hearing' })).toContainText(/Minimum met|left/)
  await page.goto('/#/insights')
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: /90/ }).click()

  const grid = page.getByRole('group', { name: /^Every box against every day/ })
  await expect(grid).toBeVisible()
  const cells = grid.getByRole('button')
  const count = await cells.count()
  expect(count).toBeGreaterThan(100)
  // Only one cell is in the tab order.
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1)

  // Scrolled to the newest end.
  const scroll = page.locator('.scroll', { has: grid })
  const at = await scroll.evaluate((el) => ({ left: el.scrollLeft, max: el.scrollWidth - el.clientWidth }))
  expect(at.left).toBeGreaterThanOrEqual(at.max - 1)

  await grid.locator('button[tabindex="0"]').focus()
  const first = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'))
  await page.keyboard.press('ArrowLeft')
  const left = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'))
  expect(left).not.toBe(first)
  expect(left?.split(':')[0]).toBe(first?.split(':')[0])
  await page.keyboard.press('ArrowDown')
  const down = await page.evaluate(() => document.activeElement?.getAttribute('data-cell'))
  expect(Number(down?.split(':')[0])).toBe(Number(left?.split(':')[0]) + 1)
  await expect(grid.locator('button[tabindex="0"]')).toHaveCount(1)
  await expect(grid.locator(`button[data-cell="${down}"]`)).toHaveAttribute('tabindex', '0')

  // Scrolled to the newest days, the names are still beside their rows.
  const edge = await scroll.evaluate((el) => el.getBoundingClientRect().left)
  const nameLeft = await grid.locator('.n').nth(1).evaluate((el) => el.getBoundingClientRect().left)
  expect(Math.abs(nameLeft - edge)).toBeLessThan(2)

  // Long names wrap rather than being cut to the same few letters.
  const clipped = await grid.locator('.n').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length)
  expect(clipped).toBe(0)
})
