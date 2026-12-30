import { expect, test, type Locator, type Page } from '@playwright/test'
import { openChapter } from './fold'

/**
 * The charts over time, on 70 made-up days up to Thursday 10 December 2026.
 * Gym on Mondays, Wednesdays and Fridays, and on Saturdays in November; bloops
 * on 20 November and 5 December; a note each Tuesday; 2 December not filled in.
 */
const TODAY = '2026-12-10'

async function seed(page: Page) {
  await page.clock.setSystemTime(new Date(`${TODAY}T12:00:00`))
  await page.goto('/#/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(500)
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => {
      const r = indexedDB.open('anchor')
      r.onsuccess = () => done(r.result)
    })
    const tx = db.transaction(['days', 'journal'], 'readwrite')
    for (let i = 0; i <= 70; i++) {
      const at = new Date(Date.UTC(2026, 11, 10) - i * 864e5)
      const date = at.toISOString().slice(0, 10)
      const dow = at.getUTCDay()
      if (date === '2026-12-02') continue
      const gym = [1, 3, 5].includes(dow) || (dow === 6 && date.slice(5, 7) === '11')
      tx.objectStore('days').put({
        date, type: 'reg', off: null, gymOff: false, log: { hear: 1800, work: i % 2 ? 7200 : 3600, ...(gym ? { gym: 2700 } : {}) }, parallel: {},
        locked: false, entered: false, wakeAt: '04:30', sleepAt: i ? '22:00' : null, japaRounds: 16,
        morningProgram: { mangala: false, japaSession: false, guruPuja: false, bhagavatam: false, minutes: 0 },
        blooped: ['2026-11-20', '2026-12-05'].includes(date), bloopNote: '', legacyScores: null,
      }, date)
      if (dow === 2) {
        const t = `${date}T09:00:00.000Z`
        tx.objectStore('journal').put({ id: `n${i}`, at: t, date, title: '', body: 'A made-up note. #start', tags: ['start'], mood: null, pinned: false, createdAt: t, updatedAt: t }, `n${i}`)
      }
    }
    await new Promise((done) => { tx.oncomplete = done })
    db.close()
  })
}

const open = async (page: Page, path: string) => {
  await page.goto('about:blank')
  await page.goto(`/#/${path}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
const card = (page: Page, title: string) => page.locator('.card2').filter({ has: page.getByRole('heading', { name: title, exact: true }) })

/** Puts a finger, or a pointer, on a part of a chart, counted from its left. */
async function point(target: Locator, share: number, touch: boolean) {
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  const position = { x: box.width * share, y: box.height / 2 }
  // The menu and the bar over Insights float over a phone's page, and would take the tap.
  if (touch) await target.tap({ position, force: true })
  else await target.hover({ position })
}

test.beforeEach(async ({ page }) => {
  await seed(page)
})

test('immersion is two lines over a dot a day, and says the day pointed at', async ({ page, isMobile }) => {
  await open(page, '')
  const chart = page.locator('.immLines')
  await expect(chart.locator('path')).toHaveCount(2)
  await expect(chart.locator('text')).toHaveText(['Total', 'Sādhana'])
  await expect(chart.locator('.day')).toHaveCount(31)
  await expect(chart.locator('.day.none')).toHaveCount(1)
  await point(chart, 0.5, isMobile)
  // The middle of 31 days: 25 November, a Wednesday. A tap is still read when the finger has gone.
  await expect(page.locator('.immTip')).toContainText('25 Nov total')
  await page.waitForTimeout(300)
  await expect(page.locator('.immTip')).toContainText('25 Nov total')
})

test('sleep is a line for bed and one for waking, broken where a night is missing', async ({ page, isMobile }) => {
  await open(page, 'insights?lens=sadhana&over=30')
  await openChapter(page, 'Rhythm')
  const nights = page.locator('.fig2.nights')
  // 1 December's morning after, and 2 December itself, are not known: the band stops and starts again.
  await expect(nights.locator('path.slept')).toHaveCount(2)
  await expect(nights.locator('path.bed')).toHaveCount(2)
  await point(nights, 0.4, isMobile)
  await expect(nights.locator('.tip')).toContainText('22:00')
})

test('bloops are a dot a day, with the longest clear run said', async ({ page, isMobile }) => {
  await open(page, 'insights?lens=sadhana&over=30')
  await openChapter(page, 'Bloops')
  const bloops = card(page, 'How often bloops came')
  await expect(bloops.locator('.dayDots i')).toHaveCount(31)
  await expect(bloops.locator('.dayDots .hit')).toHaveCount(2)
  await expect(bloops.locator('.dayDots .none')).toHaveCount(1)
  await expect(bloops.locator('.dotSaid')).toHaveText('10 Nov to 10 Dec. The longest clear run was 11 days.')
  const hit = bloops.locator('.dayDots .hit').first()
  await point(hit, 0.5, isMobile)
  await expect(bloops.locator('.dotSaid')).toContainText('20 Nov')
  await expect(bloops.locator('.dotSaid')).toContainText('a bloop')
})

test('weeks are a line with their average, and a part week stands apart', async ({ page, isMobile }) => {
  await open(page, 'insights?lens=gym&over=30')
  const gym = card(page, 'Sessions each week')
  // 9 November is cut by the range and 7 December is not over; between them 4, 4 and 2, the Wednesday not being filled in.
  await expect(gym.locator('circle.unfinished')).toHaveCount(2)
  await expect(gym.locator('.legend')).toHaveText('Average 3.3')
  await point(gym.locator('.fig2'), 0.5, isMobile)
  await expect(gym.locator('.tip')).toContainText('Sessions 4')

  await open(page, 'insights?lens=journal&over=30')
  await expect(card(page, 'Notes written, by week').locator('.legend')).toHaveText('Average 1')
  // Too few whole weeks for a line: the columns stay.
  await open(page, 'insights?lens=journal&over=7')
  await expect(card(page, 'Notes written, by week').locator('.legend')).toHaveCount(0)
  await expect(card(page, 'Notes written, by week').locator('.fig2 svg')).toBeVisible()
})

test('the later chapters of the Sādhana view are a line each, and one opened stays open', async ({ page }) => {
  await open(page, 'insights?lens=sadhana&over=30')
  const chapters = page.locator('details.chap')
  await expect(chapters.locator('h2')).toHaveText(['Rhythm', 'Japa', 'Bloops', 'Habits', 'Seals'])
  await expect(page.locator('details.chap[open]')).toHaveCount(0)
  // The finding is there without opening anything: 5 December was the last bloop.
  await expect(chapters.nth(2).locator('.finding')).toHaveText('5 days since the last bloop')

  await openChapter(page, 'Bloops')
  await expect(card(page, 'How often bloops came')).toBeVisible()
  await expect(chapters.nth(2).locator('.finding')).toBeHidden()

  await open(page, 'insights?lens=sadhana&over=90')
  await expect(page.locator('details.chap[open] h2')).toHaveText(['Bloops'])
  await chapters.nth(2).locator('> summary').click()
  await expect(page.locator('details.chap[open]')).toHaveCount(0)
  await open(page, 'insights?lens=sadhana&over=30')
  await expect(chapters).toHaveCount(5)
  await expect(page.locator('details.chap[open]')).toHaveCount(0)
})
