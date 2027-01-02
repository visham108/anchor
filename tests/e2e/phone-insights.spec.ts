import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/** What a phone shows of the longer ranges. Made-up days only; Thursday 10 December 2026. */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a phone only')
  await page.clock.setSystemTime(TODAY)
})

async function log(page: Page, date: string, box: string, minutes: number) {
  await page.goto(`/#/day/${date}`)
  const locked = page.getByRole('button', { name: /unlock/i })
  if (await locked.count()) await locked.first().click()
  await unfold(page)
  await page.getByLabel(`${box} minutes`).fill(String(minutes))
  await page.waitForTimeout(700)
}

const range = (page: Page, name: string) => page.getByRole('group', { name: 'Range' }).getByRole('button', { name })
/** How far a sideways row still has to go. */
const left = (page: Page, css: string) => page.locator(css).evaluate((e) => Math.round(e.scrollWidth - e.clientWidth - e.scrollLeft))

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`a year of the gym opens on its latest weeks, the weekdays still named (motion: ${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await log(page, '2026-01-05', 'Fitness and yoga', 45)
    await log(page, '2026-12-09', 'Fitness and yoga', 45)
    await page.goto('/#/insights?lens=gym&over=30')
    await expect(page.locator('.gymCal.tall')).toBeVisible()
    await range(page, 'This year').click()
    await expect(page.locator('.gymCal.wide')).toBeVisible()
    await expect.poll(() => left(page, '.gymCal.wide')).toBeLessThanOrEqual(1)
    expect(await page.locator('.gymCal.wide').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(100)
    await page.locator('.gymCal.wide').scrollIntoViewIfNeeded()
    await expect(page.locator('.gymCal.wide .gl.dw').first()).toBeInViewport({ ratio: 1 })
  })
}

test('the range row fades only where there is more past its edge', async ({ page }) => {
  await log(page, '2026-12-09', 'Fitness and yoga', 45)
  await page.goto('/#/insights?lens=gym&over=30')
  const row = page.locator('.rangeRow')
  await expect(row).not.toHaveClass(/moreLeft|atEnd/)
  await row.evaluate((e) => { e.scrollLeft = 100 })
  await expect(row).toHaveClass(/moreLeft/)
  await expect(row).not.toHaveClass(/atEnd/)
  await row.evaluate((e) => { e.scrollLeft = e.scrollWidth })
  await expect(row).toHaveClass(/atEnd/)
})

test('each box keeps its bar, and a row of figures stands on one line', async ({ page }) => {
  await log(page, '2026-12-08', 'Reading', 30)
  await log(page, '2026-12-09', 'Fitness and yoga', 45)
  await page.goto('/#/insights?lens=day&over=30')
  const bar = page.locator('.byBox .bx').filter({ hasText: 'Reading' }).locator('.bt i')
  await expect(bar).toBeVisible()
  for (const [path, row] of [['day', '.hb'], ['catchup', '.cuRow:not(.cuBloop)']] as const) {
    await page.goto('about:blank')
    await page.goto(`/#/insights?lens=${path}&over=30`)
    await expect(page.locator(row).first()).toBeAttached()
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true }))
    await expect(page.locator(row).first()).toBeVisible()
    const uneven = await page.locator(row).evaluateAll((rows) => rows.flatMap((r) => {
      const b = [...r.querySelectorAll('b')].map((e) => e.getBoundingClientRect())
      return b.some((x) => Math.abs(x.top - b[0]!.top) > 1 || x.height > 26) ? [r.textContent] : []
    }))
    expect(uneven).toEqual([])
  }
})

test('on Home the gym’s three figures share a line, and the strip above the bar keeps to its card', async ({ page }) => {
  await log(page, '2026-12-09', 'Fitness and yoga', 45)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#/')
  const tops = await page.locator('.hgFacts dt').evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().top)))
  expect(tops).toHaveLength(3)
  expect(new Set(tops).size).toBe(1)
  const over = await page.locator('.overMain').evaluate((card) => {
    const edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight)
    return [...card.querySelectorAll('.overStats dt')].filter((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right > edge + 0.5 }).map((e) => e.textContent)
  })
  expect(over).toEqual([])
})

test('on the narrowest phones no figure in Catch up or Habits runs into the next', async ({ page }) => {
  // Ninety hours and more asked, under the hundred where whole hours take over: the widest a time gets.
  for (const [date, minutes] of [['2026-10-26', 600], ['2026-12-09', 590]] as const) await log(page, date, 'Professional study', minutes)
  for (const width of [320, 360, 375]) {
    await page.setViewportSize({ width, height: 640 })
    for (const lens of ['catchup', 'day']) {
      await page.goto('about:blank')
      await page.goto(`/#/insights?lens=${lens}&over=90`)
      const rows = page.locator(lens === 'day' ? '.hb' : '.cuRow:not(.cuBloop)')
      await expect(rows.first()).toBeAttached()
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true }))
      await expect(rows.first()).toBeVisible()
      const touching = await rows.evaluateAll((all) => all.flatMap((r) => {
        const b = [...r.querySelectorAll('b')].map((e) => { const s = document.createRange(); s.selectNodeContents(e); return s.getBoundingClientRect() })
        return b.some((x, i) => i > 0 && x.left < b[i - 1]!.right + 2) ? [r.textContent] : []
      }))
      expect(touching, `${lens} at ${width}`).toEqual([])
    }
  }
})

test('sleep is named as the night it is, and a nap is said to count outside it', async ({ page }) => {
  for (const [date, bed, wake] of [['2026-12-08', '22:00', '04:00'], ['2026-12-09', '22:00', '04:00']] as const) {
    await page.goto(`/#/day/${date}`)
    await unfold(page)
    await page.getByLabel('Woke at').fill(wake)
    await page.getByLabel('In bed at').fill(bed)
    await page.getByLabel('Reading minutes').fill('60')
    await page.waitForTimeout(700)
  }
  await page.goto('/#/')
  await expect(page.locator('.overStats div').filter({ hasText: 'Night sleep' })).toContainText('6h 00m')
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 700 })
    const cramped = await page.locator('.overStats > div').evaluateAll((all) => all.filter((d) => [...d.children].some((e) => {
      const r = document.createRange(); r.selectNodeContents(e)
      return r.getBoundingClientRect().right > d.getBoundingClientRect().right + 0.5 || e.getClientRects()[0]!.height > 34
    })).map((d) => d.textContent))
    expect(cramped, `at ${width}`).toEqual([])
  }
  await page.goto('about:blank')
  await page.goto('/#/insights?lens=day&over=7')
  await expect(page.getByRole('heading', { name: /^Of the 24 hours, 6h 00m of night sleep/ })).toBeVisible()
  const open = page.locator('.tile').filter({ hasText: 'Not in any box' })
  await expect(open).toContainText('naps included')
  await expect(page.locator('.tile').filter({ hasText: 'From waking to bed' })).toContainText('18h 00m')
})
