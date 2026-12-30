import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/** Every page at a phone's width: nothing off the side, and every control under a thumb. */
const PAGES = ['', 'today', 'journal', 'insights?lens=sadhana', 'insights?lens=day', 'insights?lens=catchup', 'insights?lens=gym', 'insights?lens=journal', 'settings']

test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'a phone only'))

/** A day and a note, so the pages have something on them. */
async function begin(page: Page) {
  await page.goto('/#/today')
  await unfold(page)
  await page.getByLabel('Reading minutes').fill('30')
  await page.getByLabel('Today’s note').fill('A made-up note. #start')
  await page.getByRole('button', { name: 'Save note' }).click()
  await page.waitForTimeout(700)
}

/** The controls a tap finds less than 38px of, with what is drawn round them for the thumb counted in. */
const small = (page: Page) => page.evaluate(() => {
  const out: string[] = []
  for (const e of document.querySelectorAll('button, main a[href], summary, input[type=checkbox]')) {
    const box = e.getBoundingClientRect()
    if (box.width < 2 || box.height < 2 || getComputedStyle(e).visibility === 'hidden') continue
    // The header row of a card takes its tap, and a bar's blocks have their names under them.
    if (e.matches('.cToggle, .sg')) continue
    const room = getComputedStyle(e, '::after')
    const tall = Math.max(box.height, room.position === 'absolute' ? parseFloat(room.height) || 0 : 0)
    if (tall < 38) out.push(`${e.className || e.tagName} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)}: ${Math.round(tall)}`)
  }
  return out
})

test('every page fits the narrowest phone, and every control takes a thumb', async ({ page }) => {
  await begin(page)
  await page.setViewportSize({ width: 320, height: 568 })
  for (const path of PAGES) {
    await page.goto('about:blank')
    await page.goto(`/#/${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true }))
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `${path} sideways` }).toBeLessThanOrEqual(0)
    await expect.poll(() => small(page), { message: `${path} tap sizes` }).toEqual([])
  }
  await page.goto('about:blank')
  await page.goto('/#/today')
  await unfold(page)
  await expect.poll(() => small(page), { message: 'Today opened, tap sizes' }).toEqual([])
})

test('held sideways, every item of the menu is on the screen', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/#/')
  const nav = page.getByRole('navigation', { name: 'Anchor' })
  for (const name of ['Home', 'Today', 'Journal', 'Insights', 'Settings']) {
    await expect(nav.getByRole('link', { name })).toBeInViewport({ ratio: 1 })
  }
  await expect(nav.getByRole('button', { name: 'Refresh Anchor' })).toBeInViewport({ ratio: 1 })
})

test('no field makes the phone zoom in, upright or sideways', async ({ page }) => {
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height })
    for (const path of ['today', 'journal', 'settings']) {
      await page.goto('about:blank')
      await page.goto(`/#/${path}`)
      if (path === 'today') await unfold(page)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const under = await page.evaluate(() => [...document.querySelectorAll('input:not([type=checkbox], [type=file], [type=range]), select, textarea')]
        .filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.getAttribute('aria-label') ?? e.className))
      expect(under, `${path} at ${width}`).toEqual([])
    }
  }
})
