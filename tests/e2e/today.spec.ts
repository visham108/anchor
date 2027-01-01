import { expect, test, type Page } from '@playwright/test'
import { unfold, unlock } from './fold'

/**
 * These run on this device only — IndexedDB, no account, no network — which is
 * both the signed-out path and the one a test can trust.
 */

/** A known Ekādaśī in the generated New Delhi table, and a mahādvādaśī. */
const EKADASI = '2026-12-04'
const DVADASI_FAST = '2026-11-21'
/** An ordinary day a fortnight clear of either. */
const REGULAR = '2026-11-12'

/** Opens a day with its cards open, unless the test is about the folding. */
async function open(page: Page, hash = '', { folded = false } = {}) {
  await page.goto(hash ? `/#/${hash}` : '/#/today')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
  if (!folded) await unfold(page)
  else await unlock(page)
}

test('logging minutes moves the mālā and the totals', async ({ page }) => {
  await open(page, `day/${REGULAR}`)

  await page.getByLabel('Professional study minutes').fill('120')
  await expect(page.getByRole('listitem').filter({ hasText: 'Professional study' })).toContainText('Minimum met')

  // The ring leads with the time completed and says what was left, and a
  // screen reader hears the same.
  const done = '2h 00m'
  const stillOpen = (await page.locator('.malaMid .ln').innerText()).replace(' left open', '')
  expect(stillOpen).toMatch(/^\d+h \d\dm$/)
  const ring = page.getByRole('img', { name: /^Day ring/ })
  await expect(ring).toHaveAccessibleName(new RegExp(`^Day ring: ${done} completed, \\d+% of the \\d+h \\d+m minimum, ${stillOpen} left open`))
  await expect(page.locator('.malaMid b')).toHaveText(done)
  await expect(page.locator('.malaMid .eb')).toHaveText('Completed that day')
  await expect(page.locator('.malaMid .ln')).toHaveText(`${stillOpen} left open`)
  await expect(page.locator('.malaMid')).toContainText('work day')
})

test('the day ring has a section per box, and pointing at one shows that box', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Hearing minutes').fill('20')
  const sections = page.locator('.mala .sec')
  await expect(sections).toHaveCount(13)

  // The ring names no count of minimums: it speaks in time.
  await expect(page.locator('.mala')).not.toContainText('minimums met')

  // Hovering hearing's section puts hearing in the middle.
  await page.locator('.mala .sec').nth(1).locator('.hit').hover({ force: true })
  await expect(page.locator('.malaMid')).toContainText('Hearing, of')
  await expect(page.locator('.malaMid b')).toHaveText('20m')

  // A tap goes to that box's field.
  await page.locator('.mala .sec').nth(1).locator('.hit').click({ force: true })
  await expect(page.getByLabel('Hearing minutes')).toBeFocused()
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

  // The box holds the rounds' time to the half minute: 25 × 7.5 = 187.5.
  await page.getByLabel('Japa rounds').fill('25')
  await expect(japa.getByLabel('Japa minutes')).toHaveValue('187.5')
  await expect(japa).toContainText('Minimum met')
})

test('a mahādvādaśī names itself and gives its pāraṇa window', async ({ page }) => {
  // Pavitropanā 2026: Dvādaśī holds at two sunrises, so ISKCON fasts on the
  // first of them, a Vyañjulī mahādvādaśī.
  await open(page, 'day/2026-08-24')
  await expect(page.getByText(/Vyañjulī Mahādvādaśī, pāraṇa 25 Aug, 05:55–06:22/)).toBeVisible()
})

test('a fast kept on Dvādaśī is broken in the first third of the next day', async ({ page }) => {
  await open(page, `day/${DVADASI_FAST}`)
  await expect(page.getByText(/Ekādaśī, pāraṇa 22 Nov, 06:49–10:21/)).toBeVisible()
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

  await expect(page.locator('#notes-fold .chead .lab')).toHaveText('1 so far')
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
  await unfold(page)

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

  // Sādhana's time, as the band's breakdown gives it.
  const sad = page.locator('.immBand .immGroup.sad')

  await page.getByLabel('Japa rounds').fill('16')
  await expect(sad.locator('.gh b')).toHaveText('2h 00m')

  // Half an hour of kīrtana is half an hour of sādhana. It used to count for
  // nothing here: immersion read only hearing, reading and sevā.
  await page.getByLabel('Ārati and kīrtana minutes').fill('30')
  await expect(sad.locator('.gh b')).toHaveText('2h 30m')
  await expect(sad.locator('.r', { hasText: 'Ārati and kīrtana' }).locator('dd.t')).toHaveText('30m')

  // So is śloka recitation.
  await page.getByLabel('Śloka recitation minutes').fill('20')
  await expect(sad.locator('.gh b')).toHaveText('2h 50m')
  // 170 minutes of 1440 is 11.8% of the day.
  await expect(page.locator('.immBand .immCap b.tot')).toHaveText('11.8%')
  await expect(page.locator('.immBand .immCap b.sad')).toHaveText('11.8%')
})

test('the morning program counts towards the score, not immersion', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  // Sādhana's time, as the band's breakdown gives it.
  const sad = page.locator('.immBand .immGroup.sad .gh b')
  const program = page.locator('.score .bars .r', { hasText: 'Morning program' })

  // Sixteen rounds are two hours, 120 of the day's 1440 minutes.
  await page.getByLabel('Japa rounds').fill('16')
  await expect(sad).toHaveText('2h 00m')

  // A morning at the program, the japa session among it. Attending is scored,
  // but the rounds already are that japa, so immersion does not move.
  await page.getByRole('button', { name: /^Japa Session/ }).click()
  await page.getByRole('button', { name: /^Guru Pūjā/ }).click()
  await expect(program.locator('b')).toHaveText('35')
  await expect(sad).toHaveText('2h 00m')

  // Maṅgala Ārati fills the Ārati box, and that box is kīrtana like any other.
  await page.getByRole('button', { name: /^Maṅgala Ārati/ }).click()
  await expect(page.getByLabel('Ārati and kīrtana minutes')).toHaveValue('45')
  await expect(program.locator('b')).toHaveText('85')
  await expect(sad).toHaveText('2h 45m')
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

test('the morning program asks only which parts were attended', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  // The time at the program is set aside for now: no field asks for it.
  await expect(page.getByLabel('Morning program minutes')).toHaveCount(0)
  await expect(page.getByText('Time at the program')).toHaveCount(0)

  await page.getByRole('button', { name: /^Guru Pūjā/ }).click()
  await expect(page.locator('.program .den')).toHaveText('20/100')
})

test('japa time in the box sets the rounds, a round at a time', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const row = page.getByRole('listitem').filter({ hasText: 'Japa' }).first()
  const minutes = row.getByLabel('Japa minutes')
  const rounds = page.getByLabel('Japa rounds')

  // A hundred minutes is not a whole number of rounds: it settles on 13.
  await minutes.fill('100')
  await expect(minutes).toHaveValue('97.5')
  await expect(rounds).toHaveValue('13')

  // The arrows move one round, 7.5 minutes, either way.
  await minutes.press('ArrowUp')
  await expect(minutes).toHaveValue('105')
  await expect(rounds).toHaveValue('14')
  await minutes.press('ArrowDown')
  await minutes.press('ArrowDown')
  await expect(minutes).toHaveValue('90')
  await expect(rounds).toHaveValue('12')

  // Full is the vow, in rounds as well as minutes.
  await row.getByRole('button', { name: 'Full' }).click()
  await expect(rounds).toHaveValue('16')
  await expect(minutes).toHaveValue('120')
  await expect(row).toContainText('16 rounds chanted')
})

test('time given leads the day, with what of it went beyond the minimums', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Reading minutes').fill('45')

  // Reading asks 30, so 45 given is 30 toward and 15 beyond.
  await expect(page.locator('.statement b')).toHaveText('45m')
  await expect(page.locator('.statement')).toContainText('given that day, 15m of it beyond the minimums')
  // The ring says the rest: what went toward them, and what was left.
  await expect(page.locator('.malaMid b')).toHaveText('30m')

  // Nothing beyond, nothing said of it.
  await page.getByLabel('Reading minutes').fill('30')
  await expect(page.locator('.statement b')).toHaveText('30m')
  await expect(page.locator('.statement')).not.toContainText('beyond')
})

test('before noon, the bedtime on today is last night’s, and is filed on the day that ended', async ({ page }) => {
  // 02:40 on 10 December 2026, in the test's own time zone.
  await page.clock.setFixedTime(new Date(2026, 11, 10, 2, 40))
  await open(page)
  const bed = page.getByLabel('Last night, in bed at')
  await bed.fill('02:30')
  await page.waitForTimeout(700)

  // 9 December holds it, as its own late night…
  await page.goto('/#/day/2026-12-09')
  await unfold(page)
  await expect(page.getByLabel('In bed at')).toHaveValue('02:30')
  // Today still shows it, as last night's.
  await page.goto('/#/today')
  await unfold(page)
  await expect(page.getByLabel('Last night, in bed at')).toHaveValue('02:30')
})

test('after noon, the bedtime is tonight’s, as before', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 10, 21, 0))
  await open(page)
  await expect(page.getByLabel('In bed at')).toBeVisible()
  await expect(page.getByLabel('Last night, in bed at')).toHaveCount(0)
})

test('a half-written note survives leaving the page, and stays with its own day', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Today’s note').fill('Half a thought about the class')

  await page.goto('/#/insights')
  await page.goto(`/#/day/${REGULAR}`)
  await unfold(page)
  await expect(page.getByLabel('Today’s note')).toHaveValue('Half a thought about the class')

  // The day before has its own, empty field: nothing typed here goes there.
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(page.getByRole('button', { name: 'Notes for that day' })).toBeVisible()
  await unfold(page)
  await expect(page.getByLabel('Today’s note')).toHaveValue('')
})

test('Enter in a note is a new line; Ctrl or ⌘ with Enter saves', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const box = page.getByLabel('Today’s note')
  await box.fill('First line')
  await box.press('Enter')
  await box.pressSequentially('second line')
  await expect(box).toHaveValue('First line\nsecond line')
  await box.press('ControlOrMeta+Enter')
  await expect(page.locator('.dayNotes .jcard')).toContainText('second line')
  await expect(box).toHaveValue('')
})

test('the Ekādaśī heading follows the day’s own type', async ({ page }) => {
  await open(page, `day/${EKADASI}`)
  await expect(page.locator('.tithi')).toBeVisible()
  const toggle = page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Ekādaśī' })
  await toggle.click()
  await expect(page.locator('.tithi')).toHaveCount(0)

  // Marked by hand on an ordinary day, it gets a heading too.
  await open(page, `day/${REGULAR}`)
  await expect(page.locator('.tithi')).toHaveCount(0)
  await toggle.click()
  await expect(page.locator('.tithi')).toContainText('Ekādaśī')
})

test('one round fewer from one round records nought, not nothing', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByRole('button', { name: 'One round more' }).click()
  await page.getByRole('button', { name: 'One round fewer' }).click()
  await expect(page.getByLabel('Japa rounds', { exact: true })).toHaveValue('0')
})

test.describe('with the network away', () => {
  // A request the offline worker makes is one page.route never sees, and the
  // worker sometimes takes the page over before the calendar is asked for.
  // Without it, the outage below is always a real one.
  test.use({ serviceWorkers: 'block' })

  test('a calendar that fails to load once is tried again when the network returns', async ({ page }) => {
    let refused = 0
    await page.route(/new-delhi-[^/]*\.js$/, (route) => {
      refused++
      return route.abort('internetdisconnected')
    })
    await page.goto(`/#/day/${EKADASI}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
    await expect.poll(() => refused).toBeGreaterThan(0)
    const ek = page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Ekādaśī' })
    await expect(ek).toHaveAttribute('aria-pressed', 'false')

    await page.unroute(/new-delhi-[^/]*\.js$/)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(ek).toHaveAttribute('aria-pressed', 'true')
  })
})

test('a phone woken after midnight shows the new day at once, not after the next check', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 10, 23, 58))
  await open(page)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('10 December')

  // The screen was off: no timer ran. Waking it is a visibility change.
  await page.clock.setFixedTime(new Date(2026, 11, 11, 6, 5))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('heading', { level: 1 })).toContainText('11 December', { timeout: 2_000 })
})

test('immersion past 100% keeps its figure and says why', async ({ page }) => {
  await page.goto('/#/settings')
  await page.getByRole('group', { name: 'Immersion basis' }).getByRole('button', { name: 'Waking hours' }).click()
  await page.waitForTimeout(500)

  // An hour between waking and bed, and two hours of japa in it.
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Woke at').fill('04:00')
  await page.getByLabel('In bed at').fill('05:00')
  await page.getByLabel('Japa rounds').fill('16')
  const band = page.locator('.immBand')
  await expect(band.locator('.immCap b.tot')).toHaveText('200.0%')
  await expect(band.locator('.immCap')).toHaveText('Of the 1h 00m awake: 200.0% total immersion, 200.0% sādhana immersion')
  await expect(band.locator('.immBig b')).toHaveText('2h 00m')
  await expect(band.locator('.immGroup.sad .gh small')).toHaveText('100%')
  await expect(band.locator('.immOver')).toHaveText(/More is logged than the hours between waking and bed/)

  // Within the hours, nothing is said.
  await page.getByLabel('In bed at').fill('21:00')
  await expect(band.locator('.immOver')).toHaveCount(0)
})

test('Bloop is a switch: red when on, with nothing to fill in, and never in the score', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const bloop = page.getByRole('switch', { name: 'Bloop' })
  const score = page.locator('.score .scoreTop .n')
  await page.getByLabel('Japa rounds').fill('8')
  await expect(score).not.toHaveText('—')
  const before = await score.innerText()

  await expect(bloop).toHaveAttribute('aria-checked', 'false')
  await bloop.click()
  await expect(bloop).toHaveAttribute('aria-checked', 'true')
  // On is the danger red, on the track and on the word, whatever the theme.
  // Polled, because the colours ease in.
  const colours = () =>
    bloop.evaluate((b) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--danger)'
      b.append(probe)
      const red = getComputedStyle(probe).color
      probe.remove()
      const track = getComputedStyle(b.querySelector('.track')!).backgroundColor
      return { track: track === red, word: getComputedStyle(b).color === red }
    })
  await expect.poll(colours).toEqual({ track: true, word: true })
  await expect(score).toHaveText(before)

  await expect(page.locator('.bloopNote')).toHaveCount(0)
  await page.waitForTimeout(900) // the store writes a moment after the keystroke
  await page.reload()
  await unfold(page)
  await expect(page.getByRole('switch', { name: 'Bloop' })).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('switch', { name: 'Bloop' }).click()
  await expect(page.getByRole('switch', { name: 'Bloop' })).toHaveAttribute('aria-checked', 'false')
})

test('a bloop note kept from before is still shown', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByRole('switch', { name: 'Bloop' }).click()
  await page.waitForTimeout(900) // the store writes a moment after the tap
  await page.evaluate((date) => new Promise<void>((done, fail) => {
    const req = indexedDB.open('anchor')
    req.onerror = () => fail(req.error)
    req.onsuccess = () => {
      const tx = req.result.transaction('days', 'readwrite')
      const days = tx.objectStore('days')
      const got = days.get(date)
      got.onsuccess = () => days.put({ ...got.result, bloopNote: 'Late night' }, date)
      tx.oncomplete = () => { req.result.close(); done() }
      tx.onerror = () => fail(tx.error)
    }
  }), REGULAR)
  await page.reload()
  await unfold(page)
  await expect(page.locator('.bloopNote')).toHaveText('Late night')
})

test('every card on the day starts folded, each saying where it stands', async ({ page }) => {
  await open(page, `day/${REGULAR}`, { folded: true })
  const toggles = page.locator('.fold .cToggle')
  // Immersion, four sādhana cards, a group per category, and the notes.
  await expect(toggles).toHaveCount(1 + 4 + (await page.locator('.cgroup').count()) + 1)
  for (const t of await toggles.all()) await expect(t).toHaveAttribute('aria-expanded', 'false')

  await expect(page.getByLabel('Woke at')).toBeHidden()
  await expect(page.getByLabel('Japa rounds')).toBeHidden()
  await expect(page.getByLabel('Reading minutes')).toBeHidden()
  await expect(page.getByLabel('Today’s note')).toBeHidden()
  await expect(page.locator('.score')).toBeHidden()
  await expect(page.locator('.immBand .immBar')).toBeHidden()
  await expect(page.locator('.immBand .chead .lab')).toHaveText('Nothing given this day')
  for (const body of await page.locator('.foldBody').all()) await expect(body).toBeHidden()

  await expect(page.locator('#sad-wake')).toContainText('Not recorded yet')
  await expect(page.locator('#sad-japa')).toContainText('Not recorded yet')
  await expect(page.locator('#sad-program')).toContainText('0 of 100 points')
  await expect(page.locator('#notes-fold')).toContainText('Whatever is worth keeping')
})

test('immersion is one line until it is opened', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Japa rounds').fill('16')
  const band = page.locator('.immBand')
  await expect(band.locator('.chead .lab')).toHaveText('2h 00m given, 8.3% of the day')
  await expect(band.locator('.immBar')).toBeVisible()
  const toggle = band.getByRole('button', { name: 'Immersion', exact: true })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(band.locator('.immBar')).toBeHidden()
  await expect(band.locator('.chead .lab')).toHaveText('2h 00m given, 8.3% of the day')
})

test('a card opens when tapped, closes when tapped again, and its summary follows', async ({ page }) => {
  await open(page, `day/${REGULAR}`, { folded: true })
  const japa = page.getByRole('button', { name: 'Japa', exact: true })
  await japa.click()
  await expect(japa).toHaveAttribute('aria-expanded', 'true')
  await page.getByLabel('Japa rounds').fill('12')
  await expect(page.locator('#sad-japa .chead .lab')).toHaveText('12 of 16 rounds')

  await japa.click()
  await expect(japa).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByLabel('Japa rounds')).toBeHidden()
  await expect(page.locator('#sad-score .chead .lab')).toHaveText(/^Score \d+\.\d$/)

  // The whole header row is the place to tap, not only the name.
  await page.locator('#sad-wake .chead').click({ position: { x: 12, y: 50 } })
  await expect(page.getByLabel('Woke at')).toBeVisible()
})

test('another day opens folded again', async ({ page }) => {
  await open(page, `day/${REGULAR}`, { folded: true })
  await page.getByRole('button', { name: 'Morning program' }).click()
  await expect(page.getByRole('button', { name: 'Morning program' })).toHaveAttribute('aria-expanded', 'true')

  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(page.getByRole('button', { name: 'Morning program' })).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'Next day' }).click()
  await expect(page.getByRole('button', { name: 'Morning program' })).toHaveAttribute('aria-expanded', 'false')
})

test('tapping a box on the ring opens its group and puts the cursor in it', async ({ page }) => {
  await open(page, `day/${REGULAR}`, { folded: true })
  // The middle of the first section's own arc, where a finger would land.
  const at = await page.locator('.mala .sec .hit').first().evaluate((e) => {
    const arc = e as SVGPathElement
    const p = arc.getPointAtLength(arc.getTotalLength() / 2).matrixTransform(arc.getScreenCTM()!)
    return { x: p.x, y: p.y }
  })
  await page.mouse.click(at.x, at.y)
  const field = page.locator('input.eIn:focus')
  await expect(field).toHaveCount(1)
  await expect(field).toBeVisible()
  const group = page.locator('.cgroup', { has: field })
  await expect(group.locator('.cToggle')).toHaveAttribute('aria-expanded', 'true')
})

test('Enter in the last box of a group opens the next group', async ({ page }) => {
  await open(page, `day/${REGULAR}`, { folded: true })
  const first = page.locator('.cgroup').first()
  await first.locator('.cToggle').click()
  const last = first.locator('input.eIn').last()
  await last.fill('5')
  await last.press('Enter')
  const second = page.locator('.cgroup').nth(1)
  await expect(second.locator('.cToggle')).toHaveAttribute('aria-expanded', 'true')
  await expect(second.locator('input.eIn').first()).toBeFocused()
})

test('a note is written once the notes are opened', async ({ page }) => {
  await open(page, `day/${REGULAR}`, { folded: true })
  await page.getByRole('button', { name: 'Notes for that day' }).click()
  await page.getByLabel('Today’s note').fill('A quiet morning #calm')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.locator('#notes-fold .chead .lab')).toHaveText('1 so far')
})

test('a folded group counts all the time given, beyond its minimum too', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Fitness and yoga minutes').fill('65')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.locator('#cat-b .chead .lab')).toHaveText('1h 05m given, every minimum met')
})

test('on a gym rest day the gym still takes time, and says so', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const given = page.locator('.statement')
  await expect(given).not.toContainText('beyond')

  await page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Fitness rest' }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Fitness and yoga' })
  await expect(row).toContainText('Resting today')
  await row.getByLabel('Fitness and yoga minutes').fill('65')
  await expect(row).toContainText('Resting today, 1h 05m given')
  await expect(given).toContainText('1h 05m of it beyond the minimums')

  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await expect(page.locator('#cat-b .chead .lab')).toHaveText('1h 05m given, resting today')
})

test('a non-work day still takes every box, against its non-work minimums', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Non-work day' }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Professional work' })
  await expect(row).toContainText('of 30 min')
  await row.getByLabel('Professional work minutes').fill('50')
  await expect(row).toContainText('Minimum met, 20m beyond')

  await page.waitForTimeout(900) // the store writes a moment after the keystroke
  await page.reload()
  await unfold(page)
  await expect(page.getByLabel('Professional work minutes')).toHaveValue('50')
  await expect(page.getByRole('listitem').filter({ hasText: 'Professional work' })).toContainText('of 30 min')
})

/** Three earlier days, typed in as a person would. Medians: up 04:30, in bed 22:00, 16 rounds. */
async function seedUsual(page: Page) {
  const days: [string, string, string, string][] = [
    ['2026-12-07', '04:20', '21:50', '16'],
    ['2026-12-08', '04:30', '22:00', '16'],
    ['2026-12-09', '05:10', '22:40', '12'],
  ]
  for (const [date, wake, bed, rounds] of days) {
    await open(page, `day/${date}`)
    await page.getByLabel('Woke at').fill(wake)
    await page.getByLabel('In bed at').fill(bed)
    await page.getByLabel('Japa rounds').fill(rounds)
    await page.waitForTimeout(700)
  }
}

test('today offers the usual wake, bed and rounds, and nothing counts until kept', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 10, 21, 0))
  await seedUsual(page)

  await open(page, '', { folded: true })
  await expect(page.locator('#sad-wake')).toContainText('Not recorded yet, usually up 04:30, in bed 22:00')
  await expect(page.locator('#sad-japa')).toContainText('Not recorded yet, usually 16')
  await unfold(page)

  const wake = page.getByLabel('Woke at')
  await expect(wake).toHaveValue('04:30')
  await expect(wake).toHaveClass(/suggested/)
  await expect(page.getByLabel('In bed at')).toHaveValue('22:00')
  await expect(page.locator('.dial.sun')).toContainText('Your usual, not saved')
  await expect(page.getByLabel('Japa rounds')).toHaveValue('')
  await expect(page.getByLabel('Japa rounds')).toHaveAttribute('placeholder', '16')
  await expect(page.locator('.strand .b.ghost')).toHaveCount(16)
  await expect(page.locator('.strand .b.on')).toHaveCount(0)

  // Offered is not scored.
  const score = page.locator('.score')
  await expect(score.locator('.bars .r', { hasText: 'Wake-up' })).toContainText('—')
  await expect(score.locator('.bars .r', { hasText: 'Japa' })).toContainText('—')

  // A reload offers it again: nothing was saved.
  await page.waitForTimeout(700)
  await open(page)
  await expect(page.getByLabel('Woke at')).toHaveClass(/suggested/)
  await expect(page.locator('.strand .b.on')).toHaveCount(0)

  // Keep saves each one, and the score takes it in.
  await page.getByRole('button', { name: 'Keep 04:30 as your wake-up time' }).click()
  await page.getByRole('button', { name: 'Keep 16 rounds' }).click()
  await expect(page.getByLabel('Woke at')).not.toHaveClass(/suggested/)
  await expect(page.locator('.dial.sun')).not.toContainText('Your usual')
  await expect(page.getByLabel('Japa rounds')).toHaveValue('16')
  await expect(page.locator('.strand .b.on')).toHaveCount(16)
  await expect(score.locator('.bars .r', { hasText: 'Wake-up' })).not.toContainText('—')
  await expect(score.locator('.bars .r', { hasText: 'Japa' })).toContainText('100')

  await page.waitForTimeout(700)
  await open(page)
  await expect(page.getByLabel('Woke at')).toHaveValue('04:30')
  await expect(page.getByLabel('Woke at')).not.toHaveClass(/suggested/)
  await expect(page.getByLabel('Japa rounds')).toHaveValue('16')
  // Bedtime was never kept, so it is still only offered.
  await expect(page.getByLabel('In bed at')).toHaveClass(/suggested/)
})

test('typing over an offered time saves the typed time', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 10, 21, 0))
  await seedUsual(page)
  await open(page)
  await page.getByLabel('In bed at').fill('21:15')
  await expect(page.getByLabel('In bed at')).not.toHaveClass(/suggested/)
  await page.waitForTimeout(700)
  await open(page)
  await expect(page.getByLabel('In bed at')).toHaveValue('21:15')
})

test('a past day offers nothing', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 10, 21, 0))
  await seedUsual(page)
  await open(page, 'day/2026-12-06')
  await expect(page.getByLabel('Woke at')).toHaveValue('')
  await expect(page.getByText('Your usual, not saved')).toHaveCount(0)
  await expect(page.locator('.strand .b.ghost')).toHaveCount(0)
})

test('the immersion band gives the time, sādhana practice by practice and the rest by category', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  const band = page.locator('.immBand')
  const sad = band.locator('.immGroup.sad')
  const rest = band.locator('.immGroup.rest')

  // 30 minutes of reading is sādhana: all of the time given, 2.1% of the day.
  await page.getByLabel('Reading minutes').fill('30')
  await expect(band.locator('.immBig')).toHaveText('30m given')
  await expect(band.locator('.immCap')).toHaveText('Of the day: 2.1% total immersion, 2.1% sādhana immersion')
  await expect(sad.locator('.gh small')).toHaveText('100%')
  await expect(rest.locator('.none')).toHaveText('Nothing else yet')

  // An hour of professional study and a gym session are the rest, each under its category.
  await page.getByLabel('Professional study minutes').fill('60')
  await page.getByLabel('Fitness and yoga minutes').fill('45')
  await expect(band.locator('.immBig')).toHaveText('2h 15m given')
  await expect(band.locator('.immCap b.tot')).toHaveText('9.4%')
  // 30 of the 1440 minutes are sādhana.
  await expect(band.locator('.immCap b.sad')).toHaveText('2.1%')
  await expect(sad.locator('.gh b')).toHaveText('30m')
  await expect(sad.locator('.gh small')).toHaveText('22%')
  await expect(sad.locator('.r')).toHaveCount(1)
  await expect(sad.locator('.r .n')).toHaveText('Reading')
  await expect(rest.locator('.gh b')).toHaveText('1h 45m')
  await expect(rest.locator('.gh small')).toHaveText('78%')
  await expect(rest.locator('.r .n')).toHaveText(['Professional and growth', 'Body'])
  await expect(rest.locator('dd.t')).toHaveText(['1h 00m', '45m'])
  await expect(rest.locator('.r .of')).toHaveText(['Professional study', 'Fitness and yoga'])

  // The bar is the time given, cut the same way, and says so.
  await expect(band.locator('.immBar .half.sad i')).toHaveCount(1)
  await expect(band.locator('.immBar .half.rest i')).toHaveCount(2)
  await expect(band.locator('.immBar')).toHaveAttribute('aria-label',
    '2h 15m given, 9.4% of the day. Sādhana 30m: Reading 30m. The rest 1h 45m: Professional and growth 1h 00m, Body 45m.')

  // Two boxes in one category are listed under it, each with its time,
  // and drawn in two shades of the category's colour.
  await page.getByLabel('Ideation minutes').fill('15')
  const prof = rest.locator('.r', { hasText: 'Professional and growth' })
  await expect(prof.locator('.s .n')).toHaveText(['Professional study', 'Ideation'])
  await expect(prof.locator('.s .t')).toHaveText(['1h 00m', '15m'])
  const blues = await band.locator('.immBar .cat').first().locator('i').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))
  expect(blues).toHaveLength(2)
  expect(blues[0]).not.toBe(blues[1])
})

test('within sādhana each practice has its own shade of saffron', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Japa rounds').fill('16')
  await page.getByLabel('Reading minutes').fill('30')
  await page.getByLabel('Hearing minutes').fill('20')
  const blocks = page.locator('.immBand .immBar .half.sad i')
  await expect(blocks).toHaveCount(3)
  const colours = await blocks.evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))
  expect(new Set(colours).size).toBe(3)
  // Each row's swatch is its block's colour.
  const swatches = await page.locator('.immBand .immGroup.sad .sw').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor))
  expect(swatches).toEqual(colours)
})

test('a part of the immersion card can be picked out by key or click, and let go again', async ({ page }) => {
  await open(page, `day/${REGULAR}`)
  await page.getByLabel('Japa rounds').fill('16')
  await page.getByLabel('Reading minutes').fill('30')
  await page.getByLabel('Professional study minutes').fill('60')
  await page.getByLabel('Ideation minutes').fill('30')
  const band = page.locator('.immBand')
  const line = band.locator('.immPick')
  const japa = band.getByRole('button', { name: 'Pick out Japa', exact: true })
  const reading = band.locator('.immGroup.sad .r', { hasText: 'Reading' })
  await expect(line).toHaveText('Pick a part to see its share')

  // By keyboard: the name in the list is a button.
  await japa.focus()
  await page.keyboard.press('Enter')
  await expect(japa).toHaveAttribute('aria-pressed', 'true')
  await expect(reading).toHaveClass(/\bdim\b/)
  await expect(band.locator('.immBar i[data-id="read"]')).toHaveClass(/\bdim\b/)
  await expect(band.locator('.immBar i[data-id="japa"]')).not.toHaveClass(/\bdim\b/)
  // 120 of 240 minutes given, and 120 of the day's 1440.
  await expect(line).toHaveText('Japa 2h 00m, 50% of the time given, 8.3% of the day')
  await page.keyboard.press('Enter')
  await expect(japa).toHaveAttribute('aria-pressed', 'false')
  await expect(reading).not.toHaveClass(/\bdim\b/)
  await expect(line).toHaveText('Pick a part to see its share')

  // By clicking its block in the bar, and again to let go.
  const block = band.locator('.immBar i[data-id="study"]')
  await block.click()
  await expect(line).toHaveText('Professional study 1h 00m, 25% of the time given, 4.2% of the day')
  await expect(band.locator('.immBar i[data-id="idea"]')).toHaveClass(/\bdim\b/)
  await expect(band.getByRole('button', { name: 'Pick out Professional study', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await block.click()
  await expect(line).toHaveText('Pick a part to see its share')

  // A whole category: its boxes stay lit, everything else fades.
  await band.getByRole('button', { name: 'Pick out Professional and growth', exact: true }).click()
  await expect(line).toHaveText('Professional and growth 1h 30m, 38% of the time given, 6.3% of the day')
  await expect(band.locator('.immBar i[data-id="study"]')).not.toHaveClass(/\bdim\b/)
  await expect(band.locator('.immBar i[data-id="idea"]')).not.toHaveClass(/\bdim\b/)
  await expect(band.locator('.immBar i[data-id="japa"]')).toHaveClass(/\bdim\b/)

  // A held part whose time goes to nothing lets go.
  await band.getByRole('button', { name: 'Pick out Professional and growth', exact: true }).click()
  await band.getByRole('button', { name: 'Pick out Reading', exact: true }).click()
  await page.getByLabel('Reading minutes').fill('0')
  await expect(line).toHaveText('Pick a part to see its share')
})
