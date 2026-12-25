import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/**
 * Home reads what Today wrote, so the record goes in through Today's own
 * boxes first. The clock is pinned: the windows count back from today.
 */
const TODAY = new Date('2026-12-10T12:00:00')

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

async function logDay(page: Page, date: string, rounds: number, woke: string) {
  await page.goto(`/#/day/${date}`)
  await unfold(page)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
  await page.getByLabel('Woke at').fill(woke)
  await page.getByLabel('Japa rounds', { exact: true }).fill(String(rounds))
  await page.waitForTimeout(700)
}

const kpi = (page: Page, name: string) => page.locator('.kpi').filter({ has: page.locator('.kl', { hasText: name }) })

test('a new record opens on a welcome, with no empty figures, and a way into today', async ({ page }) => {
  await page.goto('/#/')
  await expect(page.getByRole('heading', { name: 'Begin with today' })).toBeVisible()
  await expect(page.locator('.kpi')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Bring your history across' })).toHaveAttribute('href', '#/settings?go=import')
  await page.getByRole('link', { name: 'Start today' }).click()
  await expect(page).toHaveURL(/#\/today$/)
  await expect(page.getByRole('button', { name: 'Wake and bed' })).toBeVisible()
})

test('the figures read the record, and the window switches and is remembered', async ({ page }) => {
  await logDay(page, '2026-12-08', 16, '04:30')
  await logDay(page, '2026-12-09', 16, '04:10')
  await page.goto('/#/')

  await expect(page.getByRole('link', { name: 'Start today' })).toBeVisible()
  const japa = kpi(page, 'Japa target met')
  await expect(japa.locator('.kv')).toHaveText(/^2\s*of 30 days$/)
  await expect(japa).toContainText('2 days running')
  await expect(kpi(page, 'Wake-up').locator('.kv b')).toHaveText('04:20')

  await page.getByRole('group', { name: 'Over the last' }).getByRole('button', { name: '7 days' }).click()
  await expect(japa.locator('.kv')).toHaveText(/^2\s*of 7 days$/)
  await page.reload()
  await expect(page.getByRole('group', { name: 'Over the last' }).getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
  await expect(japa.locator('.kv')).toHaveText(/^2\s*of 7 days$/)

  // A card opens the lens behind it, over the same stretch.
  await kpi(page, 'Wake-up').click()
  await expect(page).toHaveURL(/#\/insights\?lens=sadhana&over=7$/)
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Sādhana' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Range' }).getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')
})

test('the week opens each day, and today, for catching up', async ({ page }) => {
  await logDay(page, '2026-12-08', 16, '04:30')
  await page.goto('/#/')
  const week = page.locator('.week')
  await expect(week.getByRole('link')).toHaveCount(7)
  await expect(week.getByRole('link', { name: /not filled in/ })).toHaveCount(6)
  await week.getByRole('link').nth(4).click()
  await expect(page).toHaveURL(/#\/day\/2026-12-08$/)
  await page.goto('/#/')
  await week.getByRole('link').last().click()
  await expect(page).toHaveURL(/#\/today$/)
})

test('a bloop today shows on its card, in words as well as colour', async ({ page }) => {
  await page.goto('/#/today')
  await unfold(page)
  await page.getByRole('switch', { name: 'Bloop' }).click()
  await page.waitForTimeout(700)
  await page.goto('/#/')
  const card = kpi(page, 'Since the last bloop')
  await expect(card).toHaveClass(/alarm/)
  await expect(card).toContainText('A bloop today')
  await expect(card.locator('.kv b')).toHaveText('0')
  // The red dot on the week is said once, under it.
  await expect(page.locator('.weekKey')).toContainText('A bloop')
})

test('Home and Today are both in the menu, and each lights on its own page', async ({ page }) => {
  await page.goto('/#/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Anchor' })
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  await nav.getByRole('link', { name: 'Today' }).click()
  await expect(page).toHaveURL(/#\/today$/)
  await expect(nav.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current', 'page')
})

test('where the day goes: sādhana practice by practice, from the record', async ({ page }) => {
  await logDay(page, '2026-12-08', 16, '04:30')
  await logDay(page, '2026-12-09', 16, '04:10')
  await page.goto('/#/')
  const section = page.getByRole('region', { name: 'Where the day goes' })
  await expect(section).toContainText('An average day over the last 30 days. 2 are filled in, and the others count as zero.')
  const japa = section.locator('.boxList li').filter({ hasText: 'Japa' })
  await expect(japa.locator('.bl1 b')).toHaveText('2h 00m')
  await expect(japa).toContainText('met 2 of 2 days')
})

test('on a phone the figures are whole cards, one at a time, with dots to move between them', async ({ page }, info) => {
  await logDay(page, '2026-12-09', 16, '04:10')
  await page.goto('/#/')
  const dots = page.getByRole('group', { name: 'Figures' }).getByRole('button')
  if (info.project.name !== 'phone') {
    await expect(dots.first()).toBeHidden()
    return
  }
  await expect(dots).toHaveCount(5)
  await expect(dots.first()).toHaveAttribute('aria-current', 'true')
  await dots.nth(2).click()
  await expect(dots.nth(2)).toHaveAttribute('aria-current', 'true')
  // The card shown sits wholly inside the carousel: nothing cut at either side.
  const frame = (await page.locator('.carousel').boundingBox())!
  await expect.poll(async () => {
    const card = (await page.locator('.kpi').nth(2).boundingBox())!
    return Math.abs(card.x - frame.x) < 2 && card.x + card.width <= frame.x + frame.width + 1
  }).toBe(true)
})

test('the bloop card counts the days since the last one, and says when it was', async ({ page }) => {
  await page.goto('/#/day/2026-12-09')
  await unfold(page)
  await page.getByRole('switch', { name: 'Bloop' }).click()
  await page.waitForTimeout(700)
  await page.goto('/#/')
  const card = kpi(page, 'Since the last bloop')
  await expect(card.locator('.kv')).toHaveText(/^1\s*day$/)
  await expect(card).toContainText('Last one yesterday')
  await expect(card).toContainText('1 in the last 30 days')
})

test('immersion leads Home: today as a bar across the day, then the window, a column a day', async ({ page }) => {
  // 16 rounds are 120 minutes of sādhana; Professional study is the rest.
  await logDay(page, '2026-12-08', 16, '04:30')
  await page.getByLabel('Professional study minutes').fill('144')
  await page.waitForTimeout(700)
  await logDay(page, '2026-12-09', 16, '04:10')
  await page.goto('/#/today')
  await unfold(page)
  await page.getByLabel('Japa rounds', { exact: true }).fill('8')
  await page.getByLabel('Professional study minutes').fill('72')
  await page.waitForTimeout(700)

  await page.goto('/#/')
  const band = page.locator('.homeImm')
  await expect(band.getByRole('heading', { name: 'Immersion' })).toBeVisible()
  // It comes before the other figures.
  const order = await page.locator('.homeImm, .kpis').evaluateAll((els) => els.map((e) => e.className))
  expect(order[0]).toContain('homeImm')

  // Today: 60 minutes of japa and 72 of study, of 1440.
  await expect(band.locator('.immBig')).toHaveText('2h 12m given today')
  await expect(band.locator('.immCap b.tot')).toHaveText('9.2%')
  await expect(band.locator('.immCap b.sad')).toHaveText('4.2%')
  await expect(band.locator('.immGroup.sad .gh b')).toHaveText('1h 00m')
  await expect(band.locator('.immGroup.sad .r .n')).toHaveText('Japa')
  await expect(band.locator('.immGroup.rest .gh b')).toHaveText('1h 12m')
  await expect(band.locator('.immGroup.rest .r .n')).toHaveText('Professional and growth')
  await expect(band.locator('.immBar')).toHaveAttribute('aria-label',
    '2h 12m given today, 9.2% of the day. Sādhana 1h 00m: Japa 1h 00m. The rest 1h 12m: Professional and growth 1h 12m.')

  // The 7 days before today: (120+144) and 120 minutes, the other five empty.
  await page.getByRole('group', { name: 'Over the last' }).getByRole('button', { name: '7 days' }).click()
  const avg = band.locator('.immAvg')
  await expect(avg.locator('div', { hasText: 'Total' }).locator('dd')).toHaveText('3.8%')
  await expect(avg.locator('.sad dd')).toHaveText('2.4%')
  await expect(avg.locator('.rest dd')).toHaveText('1.4%')
  // A column for each of the seven days and today.
  await expect(band.locator('.immCols .col')).toHaveCount(8)
  await expect(band.locator('.immCols .col.none')).toHaveCount(5)

  // Arrow keys walk the days and say each one.
  await band.locator('.immCols').focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(band.locator('.immTip')).toHaveText('8 Dec total 18.3%: sādhana 8.3%, the rest 10.0%')

  await page.getByRole('group', { name: 'Over the last' }).getByRole('button', { name: '30 days' }).click()
  await expect(band.locator('.immCols .col')).toHaveCount(31)
})

test('Home and Insights give the same figures for the same days', async ({ page }) => {
  await logDay(page, '2026-12-07', 16, '04:00')
  await logDay(page, '2026-12-08', 16, '05:30')
  await logDay(page, '2026-12-09', 8, '04:10')
  await page.goto('/#/day/2026-12-08')
  await unfold(page)
  await page.getByRole('switch', { name: 'Bloop' }).click()
  await page.waitForTimeout(700)

  await page.goto('/#/')
  await page.getByRole('group', { name: 'Over the last' }).getByRole('button', { name: '7 days' }).click()
  // 40 rounds are 300 minutes; over seven days, whichever card says it.
  const aDay = '43m'
  await expect(kpi(page, 'Sādhana a day').locator('.kv b')).toHaveText(aDay)
  const over = page.locator('.overview')
  await expect(over.locator('.overBig b')).toHaveText(aDay)
  await expect(over.locator('.splitKey li', { hasText: 'Spiritual' }).locator('b')).toHaveText(aDay)
  await expect(over).toContainText('An average day over the last 7 days. 3 are filled in, and the others count as zero.')
  await expect(kpi(page, 'Wake-up').locator('.kv b')).toHaveText('04:10')
  await expect(kpi(page, 'Since the last bloop').locator('.kv')).toHaveText(/^2\s*days$/)

  await kpi(page, 'Wake-up').click()
  await page.getByText('More on the score').click()
  const glance = page.locator('.card2', { hasText: 'The period at a glance' })
  await expect(glance.locator('.tile', { hasText: 'Wake-up' }).locator('b')).toHaveText('04:10')
  await expect(page.locator('.tile', { hasText: 'Bloop-free days' })).toContainText('2 days since the last bloop')
  await expect(page.getByText('3 of 7 past days are filled in.')).toBeVisible()
})
