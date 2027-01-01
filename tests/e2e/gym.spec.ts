import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/**
 * The gym's consistency, read from days typed in through Today. Made-up days
 * only. The clock is pinned to Thursday 10 December 2026.
 *
 *   Fri 4  trained 45m          Tue 8  nothing: a planned day missed
 *   Sat 5  a rest day           Wed 9  trained 45m
 *   Sun 6  a rest day, 30m      Thu 10 today, still open
 *   Mon 7  trained 60m
 *
 * Planned: 4, 7, 8, 9. Kept: 4, 7, 9. So 75%, with 4 sessions, one of them on
 * a rest day, a run of 1 kept up to now, and the longest run 2.
 */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

async function logGym(page: Page, date: string, minutes: number | null, rest = false) {
  await page.goto(`/#/day/${date}`)
  await unfold(page)
  if (rest) await page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Fitness rest' }).click()
  if (minutes != null) await page.getByLabel('Fitness and yoga minutes').fill(String(minutes))
  await page.waitForTimeout(700)
}

async function seed(page: Page) {
  await logGym(page, '2026-12-04', 45)
  await logGym(page, '2026-12-05', null, true)
  await logGym(page, '2026-12-06', 30, true)
  await logGym(page, '2026-12-07', 60)
  await logGym(page, '2026-12-09', 45)
}

const tile = (page: Page, label: string) => page.locator('.tile').filter({ has: page.locator('span', { hasText: label }) })

test('the Gym lens reads planned days, leaving rest days out, and counts a rest-day session as a bonus', async ({ page }) => {
  await seed(page)
  await page.goto('/#/insights?lens=gym&over=7')

  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { name: /^Fitness/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Fitness and yoga: 75% of planned days trained' })).toBeVisible()
  await expect(tile(page, 'Consistency')).toContainText('75%')
  await expect(tile(page, 'Consistency')).toContainText('3 of 4 planned days trained')
  await expect(tile(page, 'Sessions a week')).toContainText('4.7')
  await expect(tile(page, 'Sessions a week')).toContainText('4 sessions, 3h 00m in all')
  await expect(tile(page, 'Kept in a row, up to now')).toContainText('1 day')
  await expect(tile(page, 'Longest run kept')).toContainText('2 days')
  await expect(tile(page, 'Longest run missed')).toContainText('1 day')
  await expect(tile(page, 'A usual session')).toContainText('45m')
  await expect(tile(page, 'Last trained')).toContainText('yesterday')
  await expect(tile(page, 'Rest days')).toContainText('2')
  await expect(tile(page, 'Rest days')).toContainText('trained on 1, a bonus')

  // The calendar: a mark for each day, and a rest day never drawn as a miss.
  const cal = page.locator('.gymCal')
  await expect(cal.locator('.gcg')).toHaveAttribute('aria-label', 'Trained 3 of 4 planned days; 2 rest days, trained on 1; today still open')
  await expect(cal.locator('.gc.trained')).toHaveCount(3)
  await expect(cal.locator('.gc.bonus')).toHaveCount(1)
  await expect(cal.locator('.gc.rest')).toHaveCount(1)
  await expect(cal.locator('.gc.missed')).toHaveCount(1)
  await expect(cal.locator('.gc.open')).toHaveCount(1)
  await expect(cal.locator('.gc.missed')).toHaveAttribute('title', 'Tue, 8 Dec: Missed')
  await expect(cal.locator('.gc.bonus')).toHaveAttribute('title', 'Sun, 6 Dec: Trained on a rest day, 30m')

  // The numbers behind the calendar.
  const day = page.locator('.card2').filter({ has: page.getByRole('heading', { name: 'Day by day' }) })
  await day.getByText('Show the numbers').click()
  await expect(day.getByRole('row').filter({ hasText: '5 Dec' })).toContainText('Rest day')
  await expect(day.getByRole('row').filter({ hasText: '8 Dec' })).toContainText('Missed')
})

test('a rest day lifts consistency rather than lowering it', async ({ page }) => {
  await seed(page)
  // Mark the missed Tuesday a rest day after all: three planned, all three kept.
  await logGym(page, '2026-12-08', null, true)
  await page.goto('/#/insights?lens=gym&over=7')
  await expect(tile(page, 'Consistency')).toContainText('100%')
  await expect(tile(page, 'Consistency')).toContainText('3 of 3 planned days trained')
  await expect(tile(page, 'Kept in a row, up to now')).toContainText('3 days')
  await expect(page.locator('.gymCal .gc.missed')).toHaveCount(0)
})

test('Home shows the gym over its window, with a way into the lens', async ({ page }) => {
  await seed(page)
  await page.goto('/#/')
  await page.getByRole('group', { name: 'Over the last' }).getByRole('button', { name: '7 days' }).click()

  const card = page.getByRole('region', { name: 'Fitness and yoga' })
  await expect(card.getByRole('heading', { name: 'Fitness and yoga' })).toBeVisible()
  await expect(card.locator('.hgCon')).toContainText('75%')
  await expect(card.locator('.hgCon')).toContainText('of planned days trained, 3 of 4, over the last 7 days')
  await expect(card.locator('.hgFacts')).toContainText('Sessions a week4.7')
  await expect(card.locator('.hgFacts')).toContainText('Kept in a row1 day')
  await expect(card.locator('.hgFacts')).toContainText('Yesterday')
  await expect(card.locator('.gymStrip .gc.trained')).toHaveCount(3)
  await expect(card.locator('.gymStrip .gc.rest')).toHaveCount(1)

  await card.getByRole('link', { name: 'More on fitness and yoga' }).click()
  await expect(page).toHaveURL(/#\/insights\?lens=gym&over=7$/)
  await expect(page.getByRole('heading', { name: 'Fitness and yoga: 75% of planned days trained' })).toBeVisible()
})

test('with no gym recorded, Home has no gym card and the lens says how to begin', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  await unfold(page)
  await page.getByLabel('Japa rounds', { exact: true }).fill('16')
  await page.waitForTimeout(700)

  await page.goto('/#/')
  await expect(page.getByRole('heading', { name: 'Fitness and yoga' })).toHaveCount(0)
  await page.goto('/#/insights?lens=gym')
  await expect(page.getByText('No fitness or yoga recorded yet.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Log a session on Today' })).toHaveAttribute('href', '#/today')
})
