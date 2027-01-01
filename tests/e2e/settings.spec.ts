import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { openBox, unfold } from './fold'

/**
 * The import tests run synthetic files, shaped like the Sādhana tracker's and
 * Timebox's real exports, through the real interface. If these pass, a
 * history in those formats moves across.
 */

const SADHANA = fileURLToPath(new URL('../fixtures/sadhana-sample.csv', import.meta.url))
const TIMEBOX = fileURLToPath(new URL('../fixtures/timebox-sample.json', import.meta.url))

async function open(page: Page) {
  await page.goto('/#/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
}

async function bring(page: Page, file: string) {
  await page.getByLabel('A file to bring in').setInputFiles(file)
  // Reading and planning a year of days takes a moment on a loaded machine.
  await expect(page.locator('.prev')).toBeVisible({ timeout: 20_000 })
}

test('a box can be renamed, recategorised, reordered and turned off', async ({ page }) => {
  await open(page)

  // The minimum first: every label on the row follows the name, so renaming
  // the box renames the way you reach its fields.
  await openBox(page, 'Hearing')
  await page.getByLabel('Hearing work-day minimum in minutes').fill('45')
  await page.getByLabel('Hearing name').fill('Śravaṇam')
  await openBox(page, 'Fitness and yoga')
  await page.getByLabel('Fitness and yoga category').selectOption('f')
  await expect(page.getByText('A work day asks for 11h 20m across 14 boxes.')).toBeVisible()

  await page.getByLabel('Japa is tracked').uncheck()
  await expect(page.getByText('A work day asks for 9h 20m across 13 boxes.')).toBeVisible()

  // The change reaches Today, which is the point of the editor.
  await page.goto('/#/day/2026-11-12')
  await unfold(page)
  await expect(page.getByRole('listitem').filter({ hasText: 'Śravaṇam' })).toContainText('45m')
  await expect(page.getByRole('listitem').filter({ hasText: 'Japa' })).toHaveCount(0)
})

test('moving a box down moves it down on Today too', async ({ page }) => {
  await open(page)
  await openBox(page, 'Japa')
  await page.getByLabel('Move Japa down').click()

  const names = page.locator('.boxes .nm')
  await expect(names.nth(0)).toHaveValue('Hearing')
  await expect(names.nth(1)).toHaveValue('Japa')

  await page.goto('/#/day/2026-11-12')
  await unfold(page)
  await expect(page.locator('.ledger li').first()).toContainText('Hearing')
})

test('the Ekādaśī round count drives the japa minimum', async ({ page }) => {
  await open(page)
  await page.getByLabel('Rounds that score 100 on Ekādaśī').fill('20')
  await page.getByLabel('Rounds that score 100 on Ekādaśī').press('Enter')
  await expect(page.getByText('At 7.5 minutes a round, the box asks for 2h 30m.')).toBeVisible()

  await page.goto('/#/day/2026-12-04')
  await unfold(page)
  await expect(page.getByRole('listitem').filter({ hasText: 'Japa' }).first()).toContainText('2h 30m')
})

test('a non-work weekday changes what that day asks for', async ({ page }) => {
  await open(page)
  await expect(page.getByText('Every day is a work day.')).toBeVisible()

  // 12 November 2026 is a Thursday.
  await page.getByRole('button', { name: 'Thu' }).click()
  await expect(page.getByText('Non-work: Thursday.')).toBeVisible()

  await page.goto('/#/day/2026-11-12')
  await unfold(page)
  await expect(page.getByRole('listitem').filter({ hasText: 'Hearing' })).toContainText('1h 00m')
})

test('a sādhana export says what it will do before it does it', async ({ page }) => {
  await open(page)
  await bring(page, SADHANA)

  await expect(page.locator('.prev h4')).toContainText('is a Sādhana tracker export')
  await expect(page.locator('.prev .big')).toContainText('adds 341 days')
  await expect(page.locator('.prev .big')).toContainText('finds nothing to disagree about')
  // Nothing is written yet.
  await expect(page.getByText('0 days · 0 notes · 0m logged')).toBeVisible()

  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.locator('.prev')).toHaveCount(0)
  await expect(page.getByText(/^341 days · 0 notes/)).toBeVisible({ timeout: 20_000 })
})

test('leaving a file alone writes nothing', async ({ page }) => {
  await open(page)
  await bring(page, SADHANA)
  await page.getByRole('button', { name: 'Leave it' }).click()
  await expect(page.locator('.prev')).toHaveCount(0)
  await expect(page.getByText('0 days · 0 notes · 0m logged')).toBeVisible()
})

test('both exports merge, and the overlap agrees', async ({ page }) => {
  // "This year" counts to today, so the day is pinned: the fixtures' 34x days
  // are read against a year that stops on 10 December.
  await page.clock.setSystemTime(new Date('2026-12-10T12:00:00'))
  await open(page)
  await bring(page, SADHANA)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^341 days/)).toBeVisible({ timeout: 20_000 })

  await bring(page, TIMEBOX)
  await expect(page.locator('.prev h4')).toContainText('is a Daily Timebox export')
  await expect(page.locator('.prev .big')).toContainText('adds 1 day, updates 8 days')
  await expect(page.locator('.prev .big')).toContainText('finds nothing to disagree about')

  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^342 days/)).toBeVisible()

  // And the history is readable: a year's worth, not ten days. A year draws
  // a cell per box per day — four thousand of them — so this one gets room.
  await page.goto('/#/insights')
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Day', exact: true }).click()
  await page.getByRole('group', { name: 'Range' }).getByRole('button', { name: 'This year' }).click()
  await expect(page.getByText(/given across 34\d of 34\d days/)).toBeVisible({ timeout: 20_000 })
})

test('an import can be undone', async ({ page }) => {
  await open(page)
  await bring(page, SADHANA)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^341 days/)).toBeVisible({ timeout: 20_000 })

  // The toast names the kind of file, not the file: a long name wrapped it
  // to three lines on a phone, and the preview had already shown it.
  await expect(page.locator('.toast')).toContainText('Brought in your Sādhana tracker export')
  await expect(page.locator('.toast')).not.toContainText('.csv')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('0 days · 0 notes · 0m logged')).toBeVisible()
})

test('a file Anchor does not know is named, not guessed at', async ({ page }) => {
  await open(page)
  await page.getByLabel('A file to bring in').setInputFiles({
    name: 'mystery.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,age\nAda,36\n'),
  })
  await expect(page.getByRole('alert')).toContainText('mystery.csv is not a file Anchor knows')
  await expect(page.locator('.prev')).toHaveCount(0)
})

test('a backup restores everything, and restores it once', async ({ page }) => {
  await open(page)
  await bring(page, SADHANA)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^341 days/)).toBeVisible({ timeout: 20_000 })

  // Take the backup the way a person does, then wipe and put it back.
  const download = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Backup (JSON)' }).click(),
  ]).then(([d]) => d)
  const path = await download.path()
  expect(download.suggestedFilename()).toMatch(/^anchor-backup-\d{4}-\d{2}-\d{2}\.json$/)

  await page.getByRole('button', { name: 'Delete all 341 days' }).click()
  await page.getByRole('button', { name: /^Confirm: delete all 341 days/ }).click()
  await expect(page.getByText('0 days · 0 notes · 0m logged')).toBeVisible()

  await bring(page, path!)
  await expect(page.locator('.prev h4')).toContainText('is an Anchor backup')
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^341 days/)).toBeVisible({ timeout: 20_000 })

  // Again, to prove a restore does not double anything.
  await bring(page, path!)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^341 days/)).toBeVisible({ timeout: 20_000 })
})

test('what is deleted can be put back', async ({ page }) => {
  await open(page)
  await bring(page, TIMEBOX)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByText(/^10 days/)).toBeVisible()

  await page.getByRole('button', { name: 'Delete all 10 days' }).click()
  await page.getByRole('button', { name: /^Confirm/ }).click()
  await expect(page.getByText('0 days · 0 notes · 0m logged')).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText(/^10 days/)).toBeVisible()
})

test('settings survive a reload', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Temple' }).click()
  await openBox(page, 'Hearing')
  await page.getByLabel('Hearing name').fill('Śravaṇam')
  // A typed name is held back for a moment so storage is not hit on every
  // keystroke; this waits that moment out rather than racing it.
  await page.waitForTimeout(700)

  await page.reload()
  await expect(page.getByRole('button', { name: 'Temple' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Śravaṇam name')).toHaveValue('Śravaṇam')
})

test('an account is offered, never imposed', async ({ page }) => {
  await open(page)

  // Anchor opens into the on-device record with no account and no network.
  // Signing in is a thing you may choose, at the bottom of Settings, not a
  // wall in front of logging your minutes.
  await expect(page.getByRole('heading', { name: 'Account', level: 2 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible()
  await expect(page.getByText('Anchor works without one.')).toBeVisible()
  await expect(page.getByText('Saved on this device')).toBeVisible()

  // And nothing about the offer stops the app working.
  await openBox(page, 'Hearing')
  await page.getByLabel('Hearing work-day minimum in minutes').fill('45')
  await page.getByLabel('Hearing work-day minimum in minutes').blur()
  await expect(page.getByText('A work day asks for 11h 20m across 14 boxes.')).toBeVisible()
})

test('a number field can be cleared and retyped without the old digits creeping in', async ({ page }) => {
  await open(page)
  const rounds = page.getByLabel('Rounds that score 100 on a regular day')
  // Clearing used to put a 1 back at once, so typing 25 saved 125.
  await rounds.fill('')
  await rounds.pressSequentially('25')
  await expect(rounds).toHaveValue('25')
  await rounds.blur()
  await expect(rounds).toHaveValue('25')
  await expect(page.getByText('The japa box asks for the same: 3h 08m on a regular day.')).toBeVisible()

  const pace = page.getByLabel('Minutes a round')
  await pace.fill('')
  await pace.pressSequentially('8')
  await pace.press('Enter')
  await expect(pace).toHaveValue('8')

  // An empty field left behind keeps what was there.
  await rounds.fill('')
  await rounds.blur()
  await expect(rounds).toHaveValue('25')
})

test('the japa box has no minimum of its own to contradict the rounds', async ({ page }) => {
  await open(page)
  await expect(page.getByLabel('Japa work-day minimum in minutes')).toHaveCount(0)
  await openBox(page, 'Japa')
  // Names are typed into fields, so the row is found by its own controls.
  const row = page.locator('.boxes li').filter({ has: page.getByLabel('Japa name') })
  await expect(row).toContainText('From your rounds')
})

test('signing in asks Supabase for Google, with PKCE and a way back here', async ({ page }) => {
  // The journey stops at Supabase's door. What Google does next is Google's,
  // and needs a real password; what belongs to Anchor is the request it makes
  // — the provider, the proof key, and an address that comes back to this app
  // rather than to the root of the domain, which under a project page is a
  // different site. A wrong value here is silent: the round trip simply
  // strands you somewhere else, so it is worth asserting rather than trying.
  const asked: string[] = []
  await page.route('**/auth/v1/authorize*', (route) => {
    asked.push(route.request().url())
    return route.abort()
  })

  await open(page)
  // Read it before the click: aborting the navigation leaves `page.url()`
  // saying something other than where the app was.
  const here = new URL(page.url()).origin
  await page.getByRole('button', { name: 'Sign in with Google' }).click()
  await expect.poll(() => asked.length, { timeout: 5000 }).toBe(1)

  const query = new URL(asked[0]).searchParams
  expect(query.get('provider')).toBe('google')
  expect(query.get('code_challenge_method')).toBe('s256')
  expect(query.get('code_challenge')).toBeTruthy()

  // Back to the page we left, not to the origin.
  const back = new URL(query.get('redirect_to') ?? '')
  expect(back.origin).toBe(here)
  expect(back.pathname).toBe('/')
  expect(back.hash).toBe('')
})

test("Anchor's own spreadsheet is pointed to the backup, not half read", async ({ page }) => {
  await open(page)
  const sheet = '﻿date,day_type,non_work,gym_rest,japa_minutes,wake_at,sleep_at,japa_rounds\n2026-03-01,regular,,no,120,04:30,22:00,16\n'
  await page.getByLabel('A file to bring in').setInputFiles({ name: 'anchor-days.csv', mimeType: 'text/csv', buffer: Buffer.from(sheet) })
  await expect(page.getByRole('alert')).toContainText("one of Anchor's spreadsheets")
  await expect(page.getByRole('alert')).toContainText('backup file')
  await expect(page.locator('.prev')).toHaveCount(0)
})

test('a Sādhana tracker file takes its Ekādaśīs from the calendar', async ({ page }) => {
  await open(page)
  await bring(page, SADHANA)
  await expect(page.locator('.prev')).toContainText(/\d+ days come in as Ekādaśī/)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  // 14 January 2026 is an Ekādaśī the file never marked.
  await page.goto('/#/day/2026-01-14')
  await unfold(page)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('14')
  await expect(page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Ekādaśī' }))
    .toHaveAttribute('aria-pressed', 'true')
  // And an ordinary day from the same file stays ordinary.
  await page.goto('/#/day/2026-01-20')
  await unfold(page)
  await expect(page.getByRole('group', { name: 'This day' }).getByRole('button', { name: 'Ekādaśī' }))
    .toHaveAttribute('aria-pressed', 'false')
})

test("a Daily Timebox file's settings are offered, not taken unasked", async ({ page }) => {
  await open(page)
  const rounds = page.getByLabel('Rounds that score 100 on Ekādaśī')
  await expect(rounds).toHaveValue('25')
  await bring(page, TIMEBOX)
  const offer = page.getByLabel(/^Use this file's settings/)
  await expect(offer).toBeVisible()
  await expect(page.locator('.prev')).toContainText('26 rounds on Ekādaśī')
  await offer.check()
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(rounds).toHaveValue('26')
  // Undo puts the settings back too.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rounds).toHaveValue('25')
})

test('at the foot of the page, the contents mark the last section', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page)
  const contents = page.getByRole('navigation', { name: 'Settings sections' })
  test.skip(!(await contents.isVisible()), 'the contents list shows on wide screens only')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(contents.getByRole('button', { name: 'Danger' })).toHaveAttribute('aria-current', 'location')

  // A section picked from the list is marked at once, even one too near the
  // end to reach the top of the screen.
  await page.evaluate(() => window.scrollTo(0, 0))
  await contents.getByRole('button', { name: 'Take it with you' }).click()
  await expect(contents.getByRole('button', { name: 'Take it with you' })).toHaveAttribute('aria-current', 'location')
})

test('light or dark is one tap from any page, and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/#/journal')
  const root = page.locator('html')
  await expect(root).not.toHaveAttribute('data-theme', /./)
  // The switch for this screen size: the rail's on a wide one, the page's on a phone.
  const flip = page.getByRole('button', { name: 'Switch to the light theme' }).locator('visible=true')
  await flip.click()
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#f3f4f8')
  expect(await page.evaluate(() => getComputedStyle(document.body).colorScheme)).toContain('light')

  // The choice is written to the device at once, but a reload in the same few milliseconds would cut that short.
  await expect.poll(() => page.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('anchor')
    open.onsuccess = () => {
      const get = open.result.transaction('meta').objectStore('meta').get('config')
      get.onsuccess = () => { open.result.close(); done(get.result?.theme) }
    }
  }))).toBe('light')
  await page.reload()
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Switch to the dark theme' }).locator('visible=true').click()
  await expect(root).toHaveAttribute('data-theme', 'dark')

  // Settings still offers the device's own choice.
  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Match the device' }).click()
  await expect(root).not.toHaveAttribute('data-theme', /./)
  await expect(page.locator('meta[name="theme-color"][media*="light"]')).toHaveAttribute('content', '#f3f4f8')
  await expect(page.locator('meta[name="theme-color"][media*="dark"]')).toHaveAttribute('content', '#0a0f1e')
})

test('a setting changed the moment Anchor first opens is kept', async ({ page }) => {
  // The first save of the boxes is held open, so the change lands before the settings that follow it.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (key !== 'activities') return put.call(this, value, key)
      const until = performance.now() + 1500
      const hold = () => { if (performance.now() < until) this.get('config').onsuccess = hold }
      const first = put.call(this, value, key)
      hold()
      return first
    }
  })
  await page.goto('/#/journal')
  await page.getByRole('button', { name: /^Switch to the (light|dark) theme$/ }).locator('visible=true').click()
  const chosen = await page.locator('html').getAttribute('data-theme')
  expect(chosen).toMatch(/light|dark/)
  await page.waitForTimeout(2500)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', chosen!)
})

test('a box name is never cut short, whatever room the list has', async ({ page }) => {
  await page.goto('/#/settings')
  await expect(page.locator('.boxes .on').first()).toBeVisible()
  // Beside the contents, under them, and the phone: each step of the layout, and both sides of it.
  for (const width of [1440, 1280, 1100, 1041, 1040, 900, 820, 768, 720, 719, 390, 360]) {
    await page.setViewportSize({ width, height: 900 })
    // The longest name, opened wherever a box is one line; the line itself wraps rather than cut.
    await openBox(page, 'Podcasts, webinars and tech news')
    await expect(page.getByLabel('Podcasts, webinars and tech news name')).toBeVisible()
    await expect.poll(() => page.locator('.boxes .nm, .boxes .boxSum b').evaluateAll((all) =>
      all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => (e as HTMLInputElement).value || e.textContent)), { message: `names cut at ${width}` }).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${width}`).toBe(true)
  }
})

test('on a phone each box is one line that opens to its fields, one at a time', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'a wide list shows every field already')
  await page.goto('/#/settings')
  const hearing = page.getByRole('button', { name: 'Change Hearing' })
  await expect(hearing).toHaveText('Change Hearing 30m, 1h 00m on a non-work day')
  await expect(page.getByLabel('Hearing name')).toBeHidden()
  // The switch needs no opening.
  await expect(page.getByLabel('Hearing is tracked')).toBeVisible()

  await hearing.click()
  await expect(page.getByLabel('Hearing name')).toBeVisible()
  await page.getByLabel('Hearing work-day minimum in minutes').fill('40')
  await page.getByLabel('Hearing work-day minimum in minutes').blur()
  await expect(hearing).toHaveText('Change Hearing 40m, 1h 00m on a non-work day')

  await page.getByRole('button', { name: 'Change Fitness and yoga' }).click()
  await expect(page.getByLabel('Fitness and yoga name')).toBeVisible()
  await expect(page.getByLabel('Hearing name')).toBeHidden()
})
