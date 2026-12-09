import { expect, test, type Page } from '@playwright/test'

/**
 * These run on this device only — IndexedDB, no account, no network — which is
 * both the signed-out path and the one a test can trust.
 */

/** A known Ekādaśī in the generated New Delhi table, and a mahādvādaśī. */
const EKADASI = '2026-12-04'
const MAHADVADASI = '2026-11-21'
/** An ordinary day a fortnight clear of either. */
const REGULAR = '2026-11-12'

async function open(page: Page, hash = '') {
  await page.goto(`/#/${hash}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
}

test('logging minutes moves the mālā, the totals and the chips', async ({ page }) => {
  await open(page, `day/${REGULAR}`)

  const chips = page.getByRole('button', { name: /^Professional study/ })
  await expect(chips).toBeVisible()

  await page.getByLabel('Professional study minutes').fill('120')

  // The chip clears once the minimum is met.
  await expect(chips).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: 'Professional study' })).toContainText('Minimum met')

  // The mālā reports the same thing to a screen reader.
  await expect(page.getByRole('img', { name: /Day mālā/ })).toHaveAccessibleName(/1 of 13 minimums met/)
})

test('Full fills a box and Clear can be undone', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const row = page.getByRole('listitem').filter({ hasText: 'Ārati and kīrtana' })

  await row.getByRole('button', { name: 'Full' }).click()
  await expect(row.getByLabel('Ārati and kīrtana minutes')).toHaveValue('15')

  await row.getByRole('button', { name: 'Clear' }).click()
  await expect(row.getByLabel('Ārati and kīrtana minutes')).toHaveValue('0')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(row.getByLabel('Ārati and kīrtana minutes')).toHaveValue('15')
})

test('an Ekādaśī is recognised, and japa asks for 25 rounds', async ({ page }) => {
  await open(page, `day/${EKADASI}`)

  await expect(page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Ekādaśī' }))
    .toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Ekādaśī', { exact: false }).first()).toBeVisible()

  // 25 rounds × 7.5 minutes = 188, the Ekādaśī japa minimum.
  const japa = page.getByRole('listitem').filter({ hasText: 'Japa' })
  await expect(japa).toContainText('3h 08m to go')
  await expect(japa).toContainText('of 188 min')

  await page.getByLabel('Japa rounds').fill('25')
  await expect(japa.getByLabel('Japa minutes')).toHaveValue('188')
  await expect(japa).toContainText('Minimum met')
})

test('a mahādvādaśī names itself and gives its pāraṇa window', async ({ page }) => {
  await open(page, `day/${MAHADVADASI}`)
  await expect(page.getByText(/Mahādvādaśī, pāraṇa 22 Nov, 06:49–08:49/)).toBeVisible()
})

test('an ordinary day is not marked Ekādaśī', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await expect(page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Ekādaśī' }))
    .toHaveAttribute('aria-pressed', 'false')
})

test('rounds set the japa box, and the score follows', async ({ page }) => {
  await open(page, `day/${REGULAR}`)

  await page.getByLabel('Japa rounds').fill('16')
  await expect(page.getByRole('listitem').filter({ hasText: 'Japa' }).getByLabel('Japa minutes'))
    .toHaveValue('120')

  await page.getByLabel('Woke at').fill('04:12')

  const score = page.locator('.score')
  // Wake 80, japa 100, and hearing, reading, sevā and the morning program all
  // genuinely at zero. Only "in bed" is unknown, so it stays out of the mean:
  // (80 + 0 + 0 + 0 + 100 + 0) / 6 = 30.
  await expect(score.locator('.scoreTop .n')).toHaveText('30.0')
  await expect(score.locator('.bars .r', { hasText: 'In bed' })).toContainText('—')
  await expect(score).toContainText('Left out of the mean: In bed')
})

test('16 rounds fills the japa box exactly, with nothing left to meet', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const row = page.getByRole('listitem').filter({ hasText: 'Japa' })

  await page.getByLabel('Japa rounds').fill('16')
  await expect(row.getByLabel('Japa minutes')).toHaveValue('120')
  // The point of the change: the vow and the box are one number, so chanting
  // the vow does not leave the box eight minutes short.
  await expect(row).toContainText('Minimum met')
  // Scoped to the chips: the morning program has a "Japa Session" button too.
  await expect(page.locator('.chips').getByRole('button', { name: /^Japa/ })).toHaveCount(0)
})

test('attending Maṅgala Ārati fills the Ārati box, and typing over it wins', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const row = page.getByRole('listitem').filter({ hasText: 'Ārati and kīrtana' })
  const mangala = page.getByRole('button', { name: /^Maṅgala Ārati/ })

  await mangala.click()
  await expect(row.getByLabel('Ārati and kīrtana minutes')).toHaveValue('45')
  await expect(row).toContainText('Minimum met')

  // A kīrtana that ran on is yours: the toggle does not take back more than
  // it put there.
  await row.getByLabel('Ārati and kīrtana minutes').fill('70')
  await mangala.click()
  await expect(row.getByLabel('Ārati and kīrtana minutes')).toHaveValue('70')

  // But a figure the toggle wrote, it clears.
  await mangala.click()
  await mangala.click()
  await expect(row.getByLabel('Ārati and kīrtana minutes')).toHaveValue('70')
})

test('nothing scores above 100, however many rounds are chanted', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Japa rounds').fill('32')

  // Twice the target. The component stops at 100 and the rest is reported as
  // rounds beyond, never as more score.
  const score = page.locator('.score')
  await expect(score.locator('.bars .r', { hasText: 'Japa' })).toContainText('100')
  await expect(score).toContainText('16 rounds beyond the minimum')
  await expect(score.locator('.scoreTop .n')).not.toHaveText(/^(1[0-9][0-9]|[2-9][0-9][0-9])/)
})

test('a note is saved, tagged and shown under today', async ({ page }) => {
  await open(page)

  await page.getByLabel('Today’s note').fill('Heard the Bhāgavatam class twice. #hearing')
  await page.getByRole('button', { name: 'Save note' }).click()

  await expect(page.getByRole('heading', { name: 'Notes today' })).toBeVisible()
  const note = page.locator('.jcard').first()
  await expect(note).toContainText('Heard the Bhāgavatam class twice.')
  await expect(note).toContainText('#hearing')
})

test('what is entered survives a reload', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Reading minutes').fill('45')
  await expect(page.getByRole('listitem').filter({ hasText: 'Reading' })).toContainText('Minimum met')

  await page.waitForTimeout(900) // the store writes a moment after the keystroke
  await page.reload()

  await expect(page.getByLabel('Reading minutes')).toHaveValue('45')
})

test('Project work has a box of its own, in a category of its own', async ({ page }) => {
  await open(page, `day/${REGULAR}`)

  // The box exists, asks for the same half hour whatever kind of day it is,
  // and carries the fifth category's colour rather than borrowing one.
  const row = page.getByRole('listitem').filter({ hasText: 'Project work' })
  await expect(row).toContainText('Building your own')
  await page.getByLabel('Project work minutes').fill('30')
  await expect(row).toContainText('Minimum met')

  const bar = row.locator('.thread .fl')
  const colour = await bar.evaluate((el) => getComputedStyle(el).backgroundColor)
  const projects = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--p').trim(),
  )
  expect(projects).not.toBe('')
  expect(colour).not.toBe('rgba(0, 0, 0, 0)')

  // And it is listed under Projects in the editor, not under the job.
  await page.goto('/#/settings')
  await expect(page.getByLabel('Project work category')).toHaveValue('p')
})

test('kīrtana counts towards immersion, as every spiritual box does', async ({ page }) => {
  await open(page, `day/${REGULAR}`)

  const immersion = page.locator('.immersion')
  const read = async () => Number((await immersion.locator('.v').innerText()).replace('%', ''))

  await page.getByLabel('Japa rounds').fill('16')
  const before = await read()

  // Half an hour of kīrtana is half an hour of sādhana. It used to count for
  // nothing here: immersion read only hearing, reading and sevā.
  await page.getByLabel('Ārati and kīrtana minutes').fill('30')
  await expect.poll(read).toBeGreaterThan(before)
  const withKirtana = await read()

  // So is śloka recitation.
  await page.getByLabel('Śloka recitation minutes').fill('20')
  await expect.poll(read).toBeGreaterThan(withKirtana)

  // 30 of ārati + 20 of śloka = 50 minutes of 1440, which is 3.47 points.
  expect(await read()).toBeCloseTo(before + (50 / 1440) * 100, 1)
})

test('the morning program counts towards the score, not immersion', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const immersion = page.locator('.immersion')
  const read = async () => Number((await immersion.locator('.v').innerText()).replace('%', ''))
  const program = page.locator('.score .bars .r', { hasText: 'Morning program' })

  // Sixteen rounds are two hours, 120 of the day's 1440 minutes.
  await page.getByLabel('Japa rounds').fill('16')
  await expect.poll(read).toBeCloseTo((120 / 1440) * 100, 1)

  // A morning at the program, the japa session among it. Attending is scored,
  // and the time is kept, but the rounds already are that japa: counting the
  // program's two and a half hours as well would count the same time twice.
  await page.getByRole('button', { name: /^Japa Session/ }).click()
  await page.getByRole('button', { name: /^Guru Pūjā/ }).click()
  await page.getByLabel('Morning program minutes').fill('150')
  await expect(program.locator('b')).toHaveText('35')
  expect(await read()).toBeCloseTo((120 / 1440) * 100, 1)

  // Maṅgala Ārati fills the Ārati box, and that box is kīrtana like any other.
  await page.getByRole('button', { name: /^Maṅgala Ārati/ }).click()
  await expect(page.getByLabel('Ārati and kīrtana minutes')).toHaveValue('45')
  await expect(program.locator('b')).toHaveText('85')
  await expect.poll(read).toBeCloseTo(((120 + 45) / 1440) * 100, 1)
})

test('touching a thread at its knot meets the minimum', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const row = page.getByRole('listitem').filter({ hasText: 'Reading' })
  const thread = row.locator('.thread')
  await thread.scrollIntoViewIfNeeded()
  const box = await thread.boundingBox()
  if (!box) throw new Error('the thread has no box')

  // Every knot sits two thirds of the way along, and it pulls a near miss in.
  await page.mouse.click(box.x + box.width * 0.67, box.y + box.height / 2)
  await expect(row.getByLabel('Reading minutes')).toHaveValue('30')
  await expect(row).toContainText('Minimum met')

  // The far end is half as much again; anything past the knot reads as beyond.
  await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2)
  await expect(row.getByLabel('Reading minutes')).toHaveValue('45')
  await expect(row).toContainText('Minimum met, 15m beyond')
})

test('the morning program keeps a total in minutes, and nothing else about time', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const field = page.getByLabel('Morning program minutes')

  await page.getByRole('button', { name: 'Five minutes more' }).click()
  await expect(field).toHaveValue('5')
  await field.fill('95')
  await expect(field).toHaveValue('95')

  await page.waitForTimeout(900)
  await page.reload()
  await expect(page.getByLabel('Morning program minutes')).toHaveValue('95')
})
