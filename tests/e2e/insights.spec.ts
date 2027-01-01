import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { openChapter, unfold } from './fold'

/**
 * Insights reads what the other two screens wrote, so each test puts the
 * record there first, through the interface, rather than reaching into
 * storage — which also proves the two screens agree on what a day is.
 */

/**
 * The day these tests are read on. Insights counts back from today, so the
 * clock is pinned: otherwise "28 days ago" becomes 29 overnight.
 */
const TODAY = new Date('2026-12-10T12:00:00')

/** Well inside a 30-day range, and a fortnight clear of any Ekādaśī. */
const DAY = '2026-11-12'

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(TODAY)
})

async function logMinutes(page: Page, box: string, minutes: number) {
  await page.goto(`/#/day/${DAY}`)
  await unfold(page)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
  await page.getByLabel(`${box} minutes`).fill(String(minutes))
  await expect(page.getByRole('listitem').filter({ hasText: box })).toContainText(/Minimum met|left/)
}

async function openInsights(page: Page, lens?: string) {
  await page.goto('/#/insights')
  await expect(page.getByRole('heading', { name: 'Insights', level: 1 })).toBeVisible()
  if (lens) await page.getByRole('group', { name: 'View' }).getByRole('button', { name: lens, exact: true }).click()
}

test('an empty record says so rather than drawing empty charts', async ({ page }) => {
  await openInsights(page)
  await expect(page.getByText('Nothing recorded yet.')).toBeVisible()
  await expect(page.locator('.card2')).toHaveCount(0)
})

test('a note alone is enough of a record to read', async ({ page }) => {
  await page.goto('/#/journal')
  await page.getByLabel('Write a new note').fill('The first thing written down. #start')
  await page.getByRole('button', { name: 'Save note' }).click()

  await openInsights(page, 'Journal')
  await expect(page.getByText('Nothing recorded yet.')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /1 note over 1 day/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: '#start is what you write about most' })).toBeVisible()
})

test('logged minutes reach the Day lens, and it speaks in days and hours', async ({ page }) => {
  await logMinutes(page, 'Professional study', 120)
  await logMinutes(page, 'Fitness and yoga', 45)

  await openInsights(page, 'Day')
  // One day of 30 past days, the others counting as zero, as on Home; the typical day is of days filled in.
  await expect(page.getByRole('heading', { name: '0% of the time given went to sādhana: 0m a day, and 6m to the rest' })).toBeVisible()
  await expect(page.locator('.tile', { hasText: 'A typical day' })).toContainText('2h 45m')
  const rest = page.locator('.side', { hasText: 'The rest' })
  await expect(rest.locator('.bx', { hasText: 'Professional study' })).toContainText('4m')
  await expect(rest.locator('.bx', { hasText: 'Fitness and yoga' })).toContainText('2m')
  // The habit, and how long ago it was kept: 12 November to 10 December.
  await expect(page.getByRole('heading', { name: 'Professional study has not been touched in 28 days' })).toBeVisible()
  // Nothing on this lens counts minimums met.
  await expect(page.getByText(/minimums met/i)).toHaveCount(0)
})

test('a part of the split can be picked out by tap or key, and let go again', async ({ page }, info) => {
  await logMinutes(page, 'Professional study', 120)
  await logMinutes(page, 'Fitness and yoga', 45)
  await openInsights(page, 'Day')

  const key = page.locator('.splitk .sk', { hasText: 'Body' })
  const other = page.locator('.splitk .sk', { hasText: 'Family' })
  // Enter and Space work wherever there is a keyboard.
  await key.focus()
  await page.keyboard.press('Enter')
  await expect(key).toHaveAttribute('aria-pressed', 'true')
  await expect(other).toHaveClass(/\bdim\b/)
  await page.keyboard.press('Enter')
  await expect(key).toHaveAttribute('aria-pressed', 'false')

  // A finger leaves no hover behind, so a tap holds the choice and a second tap lets it go.
  if (info.project.name !== 'phone') return
  await key.tap()
  await expect(key).toHaveAttribute('aria-pressed', 'true')
  await expect(other).toHaveClass(/\bdim\b/)
  await key.tap()
  await expect(key).toHaveAttribute('aria-pressed', 'false')
  await expect(other).not.toHaveClass(/\bdim\b/)
})

test('figures side by side stay level when one label wraps', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'On a wide screen the labels do not wrap.')
  await logMinutes(page, 'Professional study', 120)
  await logMinutes(page, 'Teaching children', 40)
  await openInsights(page, 'Day')

  const items = page.locator('.splitk .sk')
  const name = items.filter({ hasText: 'Professional and growth' })
  // Its neighbour in the same row of the key: the sādhana comes first.
  const beside = items.filter({ hasText: 'Spiritual' })
  const top = (l: typeof items, part: string) => l.locator(part).evaluate((e) => e.getBoundingClientRect().top)
  // The name wraps onto a second line on a phone, which is the case that matters.
  const lines = await name.locator('span').first().evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize)))
  expect(lines).toBeGreaterThan(1)
  for (const part of ['b', 'small']) expect(Math.abs((await top(name, part)) - (await top(beside, part)))).toBeLessThan(1.5)
})

test('on a wide screen, the score takes the row and the two cards under it share theirs', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'On a phone the charts stand one above the other.')
  await page.goto('/#/settings')
  await page.getByLabel('A file to bring in').setInputFiles(fileURLToPath(new URL('../fixtures/sadhana-sample.csv', import.meta.url)))
  await expect(page.locator('.prev')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.locator('.prev')).toHaveCount(0)

  await openInsights(page, 'Sādhana')
  await page.getByText('More on the score').click()
  const score = page.locator('.card2', { has: page.getByRole('heading', { name: 'Score', exact: true }) })
  const weekdays = page.locator('.card2', { hasText: 'scores highest' })
  const bhakti = page.locator('.card2', { hasText: 'of the bhakti points' })

  // The two share their row, half each, and end where the score's card ends.
  const [c, d, whole] = [await weekdays.boundingBox(), await bhakti.boundingBox(), await score.boundingBox()]
  expect(Math.abs(c!.x - whole!.x)).toBeLessThan(1.5)
  expect(Math.abs(d!.x + d!.width - whole!.x - whole!.width)).toBeLessThan(1.5)
  expect(Math.abs(c!.height - d!.height)).toBeLessThan(1.5)
  expect(Math.abs(c!.y - d!.y)).toBeLessThan(1.5)
  expect(Math.abs(c!.width - d!.width)).toBeLessThan(1.5)
  expect(d!.x).toBeGreaterThan(c!.x + c!.width)
})

test('the Day lens sets a period against the one before', async ({ page }) => {
  // 4 December is in the last 7 days; 28 November in the 7 before them.
  await page.goto('/#/day/2026-11-28')
  await unfold(page)
  await page.getByLabel('Reading minutes').fill('60')
  await page.goto('/#/day/2026-12-04')
  await unfold(page)
  await page.getByLabel('Reading minutes').fill('30')
  await page.getByLabel('Professional study minutes').fill('90')
  await page.waitForTimeout(600)

  await openInsights(page, 'Day')
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: '7 days' }).click()
  // Reading is the sādhana, study the rest; each side set against the week before.
  await expect(page.getByRole('heading', { name: '25% of the time given went to sādhana: 4m a day, and 13m to the rest' })).toBeVisible()
  await expect(page.locator('.tile', { hasText: 'Sādhana a day' })).toContainText('−4m on the 7 days before')
  await expect(page.locator('.tile', { hasText: 'The rest a day' })).toContainText('begun in this period')
})

test('every chart offers the numbers behind it', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page, 'Day')

  const figure = page.locator('.card2', { hasText: 'Sādhana and the rest, day by day' })
  await expect(figure.locator('.fig2 svg')).toBeVisible()
  // The numbers are folded under the chart, which stays in view.
  await expect(figure.getByRole('table')).toBeHidden()
  await figure.getByText('Show the numbers').click()
  await expect(figure.getByRole('table')).toBeVisible()
  await expect(figure.locator('.fig2 svg')).toBeVisible()
  await expect(figure.getByRole('columnheader', { name: 'Sādhana', exact: true })).toBeVisible()
  await expect(figure.getByRole('cell', { name: '45m' })).toBeVisible()

  // And back, so the fold is a view and not a one-way door.
  await figure.getByText('Show the numbers').click()
  await expect(figure.getByRole('table')).toBeHidden()
})

test('no axis prints the same label twice', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page, 'Day')

  const labels = await page.locator('.card2', { hasText: 'Sādhana and the rest, day by day' })
    // textContent, not innerText: an SVG <text> has no innerText to read.
    .locator('svg text[text-anchor="end"]').allTextContents()
  expect(labels.length).toBeGreaterThan(2)
  expect(new Set(labels).size).toBe(labels.length)
})

test('Ārati and kīrtana count in sādhana immersion, with a figure of their own, but not in the score', async ({ page }) => {
  await logMinutes(page, 'Ārati and kīrtana', 30)
  await page.getByLabel('In bed at').fill('00:30')
  await openInsights(page, 'Sādhana')

  const tile = page.locator('.tile', { hasText: 'Ārati and kīrtana' })
  await expect(tile).toContainText('in immersion, not the score')
  // Every practice is a line on one chart, and any one can be brought forward.
  await page.getByText('More on time').click()
  const card = page.locator('.card2', { has: page.getByRole('button', { name: 'Ārati and kīrtana', exact: true }) })
  await expect(card.locator('.fig2 svg')).toHaveCount(1)
  const pick = card.getByRole('button', { name: 'Ārati and kīrtana', exact: true })
  await pick.click()
  await expect(pick).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByRole('button', { name: 'Japa' })).toHaveClass(/\bdim\b/)
  await expect(page.locator('.barometer')).not.toContainText('Ārati')
  // A bedtime after midnight is written as the clock reads, and said so.
  await page.getByText('Every day, one row each').click()
  const row = page.locator('.entries tr', { hasText: '12 Nov' })
  await expect(row).toContainText('00:30')
  await expect(row).toContainText('after midnight')
  await expect(row).toContainText('30m')
  // The spiritual boxes' habits live here; the routine's in the Routine lens.
  await openChapter(page, 'Habits')
  await expect(page.getByRole('heading', { name: 'Ārati and kīrtana has not been touched in 28 days' })).toBeVisible()

  // Nothing outside sādhana was kept, so the Day lens says so.
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Day', exact: true }).click()
  await expect(page.getByText('Nothing outside sādhana was recorded in the last 30 days.')).toBeVisible()
})

test('the Sādhana lens scores what was entered, and says what it counted', async ({ page }) => {
  await page.goto(`/#/day/${DAY}`)
  await unfold(page)
  await page.getByLabel('Japa rounds').fill('16')

  await openInsights(page, 'Sādhana')
  await expect(page.getByText('Every past day counts, one not filled in as zero. Today is shown but never counted.')).toBeVisible()
  // Japa alone, at the target: 100 for that one component, nothing for the
  // other six, which is 100 ÷ 7 on one day out of the range.
  const barometer = page.locator('.barometer')
  await expect(barometer).toContainText('Japa')
  await expect(barometer.locator('.bigscore')).toContainText('0.')
  await openChapter(page, 'Japa')
  await expect(page.getByRole('heading', { name: 'The japa target was reached on 1 of 30 days' })).toBeVisible()
  await expect(page.getByText('How often each part of the morning program was kept')).toHaveCount(0)
})

test('the range and the lens are still there on the next visit', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page, 'Journal')
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: '90 days' }).click()
  await expect(page.getByText('What the record shows over the last 90 days.')).toBeVisible()

  await page.reload()
  await expect(page.getByText('What the record shows over the last 90 days.')).toBeVisible()
  await expect(
    page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Journal', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('a lens that was folded away opens the Day lens, and there are five lenses', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  for (const old of ['boxes', 'balance', 'together']) {
    await page.evaluate((lens) => localStorage.setItem('anchor.insights', JSON.stringify({ preset: '30', lens })), old)
    await openInsights(page)
    const lenses = page.getByRole('group', { name: 'View' }).getByRole('button')
    await expect(lenses).toHaveText(['Sādhana', 'Day', 'Catch up', 'Fitness and yoga', 'Journal'])
    await expect(lenses.filter({ hasText: 'Day' })).toHaveAttribute('aria-pressed', 'true')
  }
})

test('a custom range asks for two dates and uses them', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page, 'Day')
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'Custom' }).click()

  await page.getByLabel('Range start').fill('2026-11-10')
  await page.getByLabel('Range end').fill('2026-11-16')
  await expect(page.getByText('What the record shows over 10–16 November 2026.')).toBeVisible()
  await expect(page.getByText(/45m given across 1 of 7 days/)).toBeVisible()
})

test('setting the end date leaves the start where you left it', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page)
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'Custom' }).click()

  // Whatever start the field offers, take it as given and change only the
  // end — the commonest way to use this control. The start must not move.
  //
  // The test above only caught this on a day when the offered start and the
  // typed one happened to differ, which is most days and not all of them.
  // This one does not depend on the date at all.
  const start = page.getByLabel('Range start')
  const offered = await start.inputValue()
  expect(offered).toMatch(/^\d{4}-\d{2}-\d{2}$/)

  await page.getByLabel('Range end').fill('2026-11-16')
  await expect(page.getByText(/What the record shows over /)).toBeVisible()
  await expect(start).toHaveValue(offered)
})

test('a backwards pair is read as the pair the other way round', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page)
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'Custom' }).click()

  // Someone who fills the end first and the start second has still said what
  // they mean, so neither date is thrown away.
  await page.getByLabel('Range end').fill('2026-11-10')
  await page.getByLabel('Range start').fill('2026-11-16')
  await expect(page.getByText('What the record shows over 10–16 November 2026.')).toBeVisible()
})

test('the Sādhana lens gives total immersion, and sādhana as a part of it', async ({ page }) => {
  await page.goto(`/#/day/${DAY}`)
  await unfold(page)
  await page.getByLabel('Japa rounds').fill('16')
  await page.getByLabel('Professional work minutes').fill('120')

  await openInsights(page, 'Sādhana')
  // 120 minutes of japa and 120 of work, over the past days of the range.
  const card = page.locator('.card2', { hasText: 'total immersion' }).first()
  await expect(card.getByRole('heading')).toContainText(/% of the time was given; .*% was sādhana/)
  await expect(card.locator('.tile', { hasText: 'Sādhana share of the total' })).toContainText('50%')

  // Hours, days, weeks or years: the same time, in a different unit.
  await card.getByRole('button', { name: 'Days', exact: true }).click()
  await expect(card.locator('.tile', { hasText: 'Sādhana immersion' })).toContainText('0.1 days of sādhana')
})

test('the period summary opens on the middle day, as Home does, and switches to the average', async ({ page }) => {
  await page.goto(`/#/day/${DAY}`)
  await unfold(page)
  await page.getByLabel('Japa rounds').fill('16')
  await openInsights(page, 'Sādhana')
  await page.getByText('More on the score').click()

  const card = page.locator('.card2', { hasText: 'The period at a glance' })
  await expect(card.getByRole('heading')).toHaveText('The period at a glance: the middle day')
  await expect(card.locator('.tile', { hasText: 'Japa rounds' })).toContainText('16')
  await card.getByRole('button', { name: 'Average' }).click()
  await expect(card.getByRole('heading')).toHaveText('The period at a glance: the average day')
  await expect(card.locator('.tile', { hasText: 'Japa rounds' })).toContainText('16')
})

test('the indicators can be read by day, week, month or year', async ({ page }) => {
  await page.goto(`/#/day/${DAY}`)
  await unfold(page)
  await page.getByLabel('Japa rounds').fill('16')
  await openInsights(page, 'Sādhana')

  const grain = page.getByRole('group', { name: 'Draw the charts by' })
  await expect(grain.getByRole('button', { name: 'Daily' })).toHaveAttribute('aria-pressed', 'true')
  // The score's line is folded under the summary; opening it draws the line.
  await page.getByText('More on the score').click()
  const score = page.locator('.card2', { has: page.getByRole('heading', { name: 'Score', exact: true }) })
  await expect(score.locator('svg text', { hasText: /^Highest / })).toHaveCount(1)

  await grain.getByRole('button', { name: 'Monthly' }).click()
  await score.getByText('Show the numbers').click()
  await expect(score.getByRole('rowheader', { name: 'November 2026' })).toBeVisible()
})

test('the daily entries open the day they stand for', async ({ page }) => {
  await page.goto(`/#/day/${DAY}`)
  await unfold(page)
  await page.getByLabel('Japa rounds').fill('17')
  await openInsights(page, 'Sādhana')

  await page.getByText('Every day, one row each').click()
  const row = page.locator('.entries tr', { hasText: '12 Nov' })
  await expect(row).toContainText('17/16')
  await row.getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`#/day/${DAY}$`))
})

test('the Day lens sets the sādhana against the rest of the day, box by box', async ({ page }) => {
  await logMinutes(page, 'Professional work', 120)
  await logMinutes(page, 'Reading', 30)
  await openInsights(page, 'Day')

  await expect(page.getByRole('heading', { name: '20% of the time given went to sādhana: 1m a day, and 4m to the rest' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Reading leads the sādhana at 1m a day; Professional work leads the rest at 4m' })).toBeVisible()
  const box = page.locator('.side', { hasText: 'The rest' }).locator('.bx', { hasText: 'Professional work' })
  await expect(box).toContainText('4m')
  await expect(box).toContainText('100%')
  // No square-a-day calendar any more.
  await expect(page.getByRole('combobox', { name: 'Show' })).toHaveCount(0)

  // Only the routine's habits are here; the sādhana's are in the Sādhana lens.
  await expect(page.getByRole('heading', { name: 'Professional work has not been touched in 28 days' })).toBeVisible()
  // Row by row they are folded away until asked for.
  const habits = page.locator('.habits')
  await expect(habits).toBeHidden()
  await page.locator('.card2', { has: habits }).getByText('Show each habit').click()
  await expect(habits).toContainText('Professional work')
  await expect(habits).not.toContainText('Reading')

  await page.getByRole('group', { name: 'Draw the charts by' }).getByRole('button', { name: 'Weekly' }).click()
  await expect(page.getByRole('heading', { name: 'Sādhana and the rest, weekly' })).toBeVisible()
})

test('All time starts where the record starts', async ({ page }) => {
  await logMinutes(page, 'Hearing', 45)
  await openInsights(page, 'Day')
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'All time' }).click()
  await expect(page.getByText('What the record shows over all time.')).toBeVisible()
  await expect(page.getByText(/45m given across 1 of \d+ days/)).toBeVisible()
})

test('the Day and Sādhana views add the same days to the same total', async ({ page }) => {
  // Seventeen rounds are 127.5 minutes: rounding each day before adding would drift by a minute.
  for (const d of ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']) {
    await page.goto(`/#/day/${d}`)
    await unfold(page)
    await page.getByLabel('Japa rounds', { exact: true }).fill('17')
    await page.waitForTimeout(700)
  }
  await openInsights(page, 'Day')
  await expect(page.getByText(/^8h 30m given across 4 of 30 days/)).toBeVisible()
  await openInsights(page, 'Sādhana')
  await expect(page.locator('.tile', { hasText: 'Total immersion' })).toContainText('8h 30m given')
})
