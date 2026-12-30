import { expect, test, type Page } from '@playwright/test'
import { signedIn } from './account'
import { openBox } from './fold'

/** Letting an AI app in, choosing what it may do, and shutting it out again. */
const APP = { name: 'Some AI', client: 'c-1', redirect: 'https://ai.example/callback' }

/** The app's own page, which the browser is sent back to. */
async function appPage(page: Page) {
  await page.route('https://ai.example/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Back in the app</h1>' }))
}

const toggle = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('the page says who asks and where it leads, and starts with everything allowed', async ({ page }) => {
  await appPage(page)
  const acc = await signedIn(page, { asking: APP })
  await page.goto('/connect.html?authorization_id=req-1')
  await expect(page.getByRole('heading', { name: 'Let “Some AI” use your Anchor?' })).toBeVisible()
  await expect(page.locator('.connect')).toContainText('ai.example')
  await expect(toggle(page, 'See your figures')).toHaveAttribute('aria-pressed', 'true')
  await expect(toggle(page, 'Change your days and notes')).toHaveAttribute('aria-pressed', 'true')
  await expect(toggle(page, 'Change boxes and settings')).toHaveAttribute('aria-pressed', 'true')
  await expect(toggle(page, 'Read your journal')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.connect')).toContainText('can’t delete a note or a past day’s whole log')
  // The request is off the address, so it is in no history entry or bookmark.
  expect(page.url()).not.toContain('authorization_id')

  await toggle(page, 'Change your days and notes').click()
  await page.getByRole('button', { name: 'Allow', exact: true }).click()
  await page.waitForURL('https://ai.example/callback?code=abc')
  expect(acc.tables.connected_apps).toHaveLength(1)
  expect(acc.tables.connected_apps![0]).toMatchObject({ client_id: 'c-1', name: 'Some AI', see_figures: true, can_log: false, read_journal: true, can_set: true })
})

test('refusing keeps nothing and tells the app so', async ({ page }) => {
  await appPage(page)
  const acc = await signedIn(page, { asking: APP })
  await page.goto('/connect.html?authorization_id=req-1')
  await page.getByRole('button', { name: 'Don’t allow' }).click()
  await page.waitForURL('https://ai.example/callback?error=access_denied')
  expect(acc.tables.connected_apps).toEqual([])
})

test('the switches keep each other honest, and one at least must be on', async ({ page }) => {
  await signedIn(page, { asking: APP })
  await page.goto('/?authorization_id=req-1')
  await toggle(page, 'See your figures').click()
  await expect(toggle(page, 'Change your days and notes')).toHaveAttribute('aria-pressed', 'false')
  await expect(toggle(page, 'Change boxes and settings')).toHaveAttribute('aria-pressed', 'false')
  await toggle(page, 'Read your journal').click()
  await expect(page.getByRole('button', { name: 'Allow', exact: true })).toBeDisabled()
  await toggle(page, 'Change your days and notes').click()
  await expect(toggle(page, 'See your figures')).toHaveAttribute('aria-pressed', 'true')
})

test('an app disconnected before is asked about again, not waved through', async ({ page }) => {
  await appPage(page)
  const grant = { client: { id: 'c-1', name: 'Some AI', uri: '', logo_uri: '' }, scopes: [], granted_at: '2026-12-01T00:00:00Z' }
  const acc = await signedIn(page, { asking: APP, grants: [grant] })
  await page.goto('/connect.html?authorization_id=req-1')
  await expect(page.getByRole('heading', { name: /^Let/ })).toBeVisible()
  expect(acc.grants).toEqual([])
})

test('an address that is a script is not opened', async ({ page }) => {
  await signedIn(page, { asking: { ...APP, name: 'Bad\u202e app', redirect: 'javascript:alert(1)//' } })
  await page.goto('/connect.html?authorization_id=req-1')
  await expect(page.getByRole('heading', { name: 'Let “Bad app” use your Anchor?' })).toBeVisible()
  await page.getByRole('button', { name: 'Allow', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('will not open')
})

test('signed out, it asks for the sign-in first and remembers the request', async ({ page }) => {
  await signedIn(page, { asking: APP }, true)
  await page.goto('/connect.html?authorization_id=req-1')
  await expect(page.getByRole('heading', { name: 'An app wants to use your Anchor' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible()
  // Coming back from Google lands on the plain address.
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'An app wants to use your Anchor' })).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('heading', { name: 'Begin with today' })).toBeVisible()
})

test('a request that has run out says so', async ({ page }) => {
  await signedIn(page)
  await page.goto('/connect.html?authorization_id=old')
  await expect(page.getByRole('heading', { name: 'This request has run out' })).toBeVisible()
  await page.getByRole('button', { name: 'Open Anchor' }).click()
  await expect(page.locator('.homeSky')).toBeVisible()
})

test('Settings lists what is connected, changes what it may do and shuts it out', async ({ page }) => {
  const acc = await signedIn(page)
  acc.tables.connected_apps = [{ id: 'a', kind: 'app', name: 'Some AI', client_id: 'c-1', see_figures: true, can_log: true, read_journal: false, created_at: '2026-12-01T00:00:00Z', last_used_at: null, expires_at: null }]
  await page.goto('/#/settings')
  const block = page.locator('#set-ai-apps')
  await expect(block.getByLabel('Anchor’s address for AI apps')).toHaveValue(/\/functions\/v1\/mcp$/)
  const may = block.getByRole('group', { name: 'What Some AI may do' })
  await may.getByRole('button', { name: 'Read your journal' }).click()
  await expect.poll(() => acc.tables.connected_apps![0]!.read_journal).toBe(true)
  await block.getByRole('button', { name: 'Disconnect Some AI' }).click()
  await expect(block.getByText('Some AI')).toHaveCount(0)
  expect(acc.tables.connected_apps).toEqual([])
  expect(acc.log.some((l) => l.startsWith('DELETE /auth/v1/user/oauth/grants'))).toBe(true)
})

test('a personal key is shown once and only its fingerprint is sent', async ({ page }) => {
  const acc = await signedIn(page)
  await page.goto('/#/settings')
  const block = page.locator('#set-ai-apps')
  await block.getByText('For an app that cannot sign in through a browser').click()
  await block.getByLabel('What the key is for').fill('Laptop')
  await block.getByRole('button', { name: 'Make a key' }).click()
  const key = await block.getByLabel('Your new key').inputValue()
  expect(key).toMatch(/^anchor_[\w-]{43}$/)
  const row = acc.tables.connected_apps![0]!
  expect(row).toMatchObject({ kind: 'key', name: 'Laptop', read_journal: true })
  expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/)
  expect(JSON.stringify(acc.tables)).not.toContain(key)
  await block.getByRole('button', { name: 'I have kept it' }).click()
  await expect(block.getByLabel('Your new key')).toHaveCount(0)
})

test('both sections stay out of sight until the account has them', async ({ page }) => {
  await signedIn(page, { missing: new Set(['connected_apps', 'reminders']) })
  await page.goto('/#/settings')
  await expect(page.locator('#set-account')).toContainText('someone@example.com')
  await expect(page.locator('#set-ai-apps')).toHaveCount(0)
  await expect(page.locator('#set-reminders')).toHaveCount(0)
})

test('what an AI logged shows up in an open Anchor, and an edit here keeps it', async ({ page }) => {
  const acc = await signedIn(page)
  const d = new Date()
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const day = (over: object, at: string) => ({ user_id: '11111111-1111-4111-8111-111111111111', date: today, day_type: 'reg', log: {}, morning_program: {}, japa_rounds: null, updated_at: at, client_at: at, ...over })
  acc.tables.days = [day({ japa_rounds: 4 }, new Date(Date.now() - 60_000).toISOString())]
  await page.goto('/#/')
  const rounds = page.locator('.homeNow .stats').getByText('4 of 16')
  await expect(rounds).toBeVisible()
  acc.tables.days = [day({ japa_rounds: 12, log: { read: 1800 } }, new Date().toISOString())]
  await page.waitForTimeout(2100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.homeNow .stats').getByText('12 of 16')).toBeVisible()

  // An edit made here afterwards carries what the AI logged with it.
  await page.goto('/#/today')
  await page.getByRole('button', { name: 'Everything entered' }).click()
  await expect.poll(() => acc.tables.days![0]).toMatchObject({ entered: true, japa_rounds: 12, log: { read: 1800 } })
})

const OWNER = '11111111-1111-4111-8111-111111111111'
const note = (id: string, body: string, at: string) => ({ id, user_id: OWNER, at, date: at.slice(0, 10), title: '', body, tags: [], mood: null, pinned: false, created_at: at, updated_at: at, changed_at: at, photos: [], place: '', weather: '' })
const look = async (page: Page) => {
  await page.waitForTimeout(2100)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

test('settings, boxes and a deleted note reach an open Anchor, and an edit here keeps them', async ({ page }) => {
  const acc = await signedIn(page)
  const old = '2026-12-01T10:00:00Z'
  const [a, b] = ['22222222-2222-4222-8222-222222222221', '22222222-2222-4222-8222-222222222222']
  acc.tables.journal_entries = [note(a, 'The first note', old), note(b, 'The second note', old)]
  await page.goto('/#/settings')
  const target = page.getByLabel('Rounds that score 100 on a regular day')
  await expect(target).toHaveValue('16')
  // A new account's first save, boxes then settings, is over before anything else changes them.
  await expect.poll(() => acc.log.filter((l) => l === 'POST /rest/v1/settings').length).toBeGreaterThan(0)
  await expect.poll(() => acc.tables.settings!.length).toBe(1)

  const now = new Date().toISOString()
  const config = acc.tables.settings![0]!.config as object
  acc.tables.settings = [{ user_id: OWNER, config: { ...config, japaRoundsTarget: 20, theme: 'dark' }, updated_at: now }]
  acc.tables.activities = acc.tables.activities!.map((x) => (x.id === 'gym' ? { ...x, name: 'Strength', updated_at: now } : x))
  acc.tables.journal_entries = acc.tables.journal_entries!.filter((x) => x.id === b)
  acc.tables.journal_tombstones = [{ user_id: OWNER, id: a, deleted_at: now }, { user_id: OWNER, id: b, deleted_at: now }]
  await look(page)
  await expect(target).toHaveValue('20')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await openBox(page, 'Strength')
  await expect(page.getByLabel('Strength name')).toBeVisible()

  // One setting changed here goes up with the others as they now are.
  await page.getByLabel('Rounds that score 100 on Ekādaśī').fill('30')
  await page.keyboard.press('Enter')
  await expect.poll(() => acc.tables.settings![0]!.config).toMatchObject({ japaRoundsTarget: 20, japaEkadasiRounds: 30, theme: 'dark' })

  await page.goto('/#/journal')
  await expect(page.getByText('The second note')).toBeVisible()
  await expect(page.getByText('The first note')).toHaveCount(0)
})

test('what an AI changed is listed in Settings and can be undone there', async ({ page }) => {
  const acc = await signedIn(page)
  const now = new Date().toISOString()
  const change = (id: string, over: object) => ({ id, user_id: OWNER, app: 'Some AI', at: now, what: 'day', key: '2026-12-20', added: false, now_stamp: now, ...over })
  acc.tables.connector_changes = [change('c1', {}), change('c2', { what: 'note', key: 'n' }), change('c3', { what: 'settings', key: '' })]
  acc.undo = (id) => {
    if (id === 'c1') return false
    acc.tables.connector_changes = acc.tables.connector_changes!.filter((c) => c.id !== id)
    acc.tables.journal_entries!.push(note('33333333-3333-4333-8333-333333333333', 'Back again', new Date().toISOString()))
    return true
  }
  await page.goto('/#/settings')
  const block = page.locator('#set-ai-apps')
  await block.getByText('What AI apps changed in the last 30 days').click()
  const list = block.getByRole('list', { name: 'Changes made by AI apps' })
  await expect(list.getByRole('listitem')).toHaveCount(3)
  await expect(list).toContainText('Changed 20 Dec 2026')
  await list.getByRole('button', { name: /^Undo: Changed a note/ }).click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await list.getByRole('button', { name: /^Undo: Changed 20 Dec/ }).click()
  await expect(block.getByRole('alert')).toContainText('changed again since')
  await page.goto('/#/journal')
  await expect(page.getByText('Back again')).toBeVisible()
})
