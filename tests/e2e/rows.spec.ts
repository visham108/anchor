import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/**
 * On a desk every row of cards is full, and the cards in it are one size.
 * No half card stands alone above or below a wide one.
 */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

/** What is wrong with the rows of a grid: a gap at the end, or uneven cards. */
const uneven = (page: Page, grid: string) => page.evaluate((sel) => {
  const found: string[] = []
  for (const g of document.querySelectorAll<HTMLElement>(sel)) {
    if (!g.offsetParent) continue
    const right = g.getBoundingClientRect().right
    const rows = new Map<number, DOMRect[]>()
    for (const c of g.children) {
      if (getComputedStyle(c).position === 'absolute') continue // read aloud, not laid out
      const r = c.getBoundingClientRect()
      const at = [...rows.keys()].find((t) => Math.abs(t - r.top) < 4) ?? r.top
      rows.set(at, [...(rows.get(at) ?? []), r])
    }
    for (const [top, cells] of rows) {
      const gap = right - Math.max(...cells.map((r) => r.right))
      const spread = (k: 'width' | 'height') => Math.max(...cells.map((r) => r[k])) - Math.min(...cells.map((r) => r[k]))
      if (gap > 3) found.push(`${sel}: ${Math.round(gap)}px empty at ${Math.round(top)}`)
      if (spread('width') > 3 || spread('height') > 3) found.push(`${sel}: uneven cards at ${Math.round(top)}`)
    }
  }
  return found
}, grid)

test('every row of cards on Insights and Home is full, and its cards are one size', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has one column')
  test.setTimeout(90_000)
  for (const date of ['2026-10-14', '2026-11-20', '2026-12-08', '2026-12-09']) {
    await page.goto(`/#/day/${date}`)
    await unfold(page)
    await page.getByLabel('Reading minutes').fill('30')
    await page.getByLabel('Gym minutes').fill('45')
    await page.waitForTimeout(700)
  }
  await page.goto('/#/journal')
  await page.getByLabel('Write a new note').fill('A made-up note. #start')
  await page.getByRole('button', { name: 'Save note' }).click()

  for (const width of [1100, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const lens of ['sadhana', 'day', 'catchup', 'gym', 'journal']) {
      for (const over of ['7', '30', '90']) {
        await page.goto(`/#/insights?lens=${lens}&over=${over}`)
        await expect(page.getByRole('group', { name: 'View' }).locator('[aria-pressed=true]')).toBeVisible()
        await expect(page.locator('.ins .card2').first()).toBeVisible()
        // The folded parts are laid out by the same rule, so open them too.
        await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>('details.tray').forEach((d) => { d.open = true }))
        await expect.poll(() => uneven(page, '.ins'), { message: `${lens}, ${over} days, ${width}px` }).toEqual([])
      }
    }
    await page.goto('/#/')
    await expect(page.locator('.kpis')).toBeVisible()
    await expect.poll(() => uneven(page, '.kpis')).toEqual([])
    await expect.poll(() => uneven(page, '.homePair')).toEqual([])
  }
})

test('cards side by side keep their numbers level, also once one is opened', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has one column')
  await page.goto('/#/day/2026-12-09')
  await unfold(page)
  await page.getByLabel('Reading minutes').fill('30')
  await page.waitForTimeout(700)
  await page.goto('/#/insights?lens=sadhana&over=30')
  await page.locator('details.tray > summary', { hasText: 'More on the score' }).click()

  const pair = page.locator('.ins.inner').first().locator('.card2:not(.wide)')
  await expect(pair).toHaveCount(2)
  const tops = () => pair.locator('.numbers > summary').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)))
  const level = async () => { const [a, b] = await tops(); return Math.abs(a! - b!) }
  await expect.poll(level).toBeLessThanOrEqual(1)
  await pair.first().locator('.numbers > summary').click()
  await expect(pair.first().getByRole('table')).toBeVisible()
  await expect.poll(level).toBeLessThanOrEqual(1)
})

test('two plots side by side start on one line, though one caption runs longer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has one column')
  await page.goto('/#/journal')
  await page.getByLabel('Write a new note').fill('A made-up note. #start')
  await page.getByRole('button', { name: 'Save note' }).click()
  await page.goto('/#/insights?lens=journal&over=30')
  const card = (name: string) => page.locator('.card2', { has: page.getByRole('heading', { name }) })
  const [notes, words] = [card('Notes written, by week'), card('Words written, by week')]
  await expect(notes.locator('.fig2')).toBeVisible()
  // The words' caption made to run on, as a longer one would.
  await words.locator('.cap').evaluate((e) => { e.textContent = 'A caption that says a good deal more than the one beside it. '.repeat(3) })
  const heights = await Promise.all([notes, words].map((c) => c.locator('.cap').evaluate((e) => e.getBoundingClientRect().height)))
  expect(heights[1]!).toBeGreaterThan(heights[0]! + 8)
  const [a, b] = [(await notes.locator('.fig2').boundingBox())!, (await words.locator('.fig2').boundingBox())!]
  expect(Math.abs(a.y - b.y)).toBeLessThan(1.5)
  expect(Math.abs(a.height - b.height)).toBeLessThan(1.5)
})
