import { expect, test, type Page } from '@playwright/test'
import { signedIn } from './account'

/** Being told about past days not marked as entered: on Home, and by notification. */
const key = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const marked = (n: number, entered: boolean) => ({ user_id: '11111111-1111-4111-8111-111111111111', date: key(n), day_type: 'reg', log: { read: 1800 }, morning_program: {}, entered, updated_at: '2026-12-01T00:00:00Z' })

/** A browser that takes notifications, without a real service behind it. */
async function pushable(page: Page, permission: NotificationPermission = 'granted') {
  await page.addInitScript((p) => {
    let sub: object | null = null
    const made = (k: ArrayBuffer) => ({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc', options: { applicationServerKey: k },
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'd'.repeat(87), auth: 'a'.repeat(22) } }),
      unsubscribe: async () => { sub = null; return true },
    })
    Object.defineProperty(Notification, 'permission', { get: () => p })
    Notification.requestPermission = async () => p
    PushManager.prototype.getSubscription = async () => sub as PushSubscription | null
    PushManager.prototype.subscribe = async (o) => (sub = made((o!.applicationServerKey as Uint8Array<ArrayBuffer>).buffer)) as unknown as PushSubscription
  }, permission)
}

test('Home names the past days not marked, latest first, each a way to that day', async ({ page }) => {
  const acc = await signedIn(page)
  acc.tables.days = [marked(9, true), marked(3, true), marked(2, false)]
  await page.goto('/#/')
  const box = page.locator('.unmarked')
  await expect(box.getByRole('heading')).toHaveText('7 days not marked as entered')
  await expect(box.getByRole('link')).toHaveCount(5)
  await expect(box).toContainText('and 2 earlier')
  await box.getByRole('link').first().click()
  await expect(page).toHaveURL(new RegExp(`#/day/${key(1)}$`))
})

test('Home says nothing when every day is marked, or the mark was never used', async ({ page }) => {
  const acc = await signedIn(page)
  acc.tables.days = [marked(3, false), marked(2, false)]
  await page.goto('/#/')
  await expect(page.locator('.homeNow')).toBeVisible()
  await expect(page.locator('.unmarked')).toHaveCount(0)
  acc.tables.days = [marked(2, true), marked(1, true)]
  await page.reload()
  await expect(page.locator('.homeNow')).toBeVisible()
  await expect(page.locator('.unmarked')).toHaveCount(0)
})

test('turning reminders on, moving the hour, testing and turning them off', async ({ page }) => {
  await pushable(page)
  const acc = await signedIn(page)
  await page.goto('/#/settings?go=reminders')
  const block = page.locator('#set-reminders')
  await block.getByRole('button', { name: 'Remind me on this device' }).click()
  await expect(block.getByLabel('The hour reminders are sent')).toHaveValue('9')
  expect(acc.tables.push_devices).toMatchObject([{ endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }])
  expect(acc.tables.reminders![0]!.vapid_public).toMatch(/^[\w-]{87}$/)
  expect(acc.tables.reminders![0]!.vapid_private).toMatch(/^[\w-]{43}$/)
  await block.getByLabel('The hour reminders are sent').selectOption('20')
  await expect.poll(() => acc.tables.reminders![0]!.hour).toBe(20)
  await block.getByRole('button', { name: 'Send a test' }).click()
  await expect(page.locator('.toastRegion')).toContainText('A test is on its way')
  await block.getByRole('button', { name: 'Turn off on this device' }).click()
  await expect(block.getByRole('button', { name: 'Remind me on this device' })).toBeVisible()
  expect(acc.tables.push_devices).toEqual([])
})

test('a browser that blocks notifications is told how to put that right', async ({ page }) => {
  await pushable(page, 'denied')
  await signedIn(page)
  await page.goto('/#/settings')
  await expect(page.locator('#set-reminders')).toContainText('blocked in this browser')
})

test('a reminder that arrives is shown, and one that cannot be read still says something true', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'the service worker is the same on both')
  await context.grantPermissions(['notifications'])
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  const cdp = await context.newCDPSession(page)
  let registrationId = ''
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { registrationId = e.registrations[0]?.registrationId ?? registrationId })
  await cdp.send('ServiceWorker.enable')
  await expect.poll(() => registrationId).not.toBe('')
  const origin = new URL(page.url()).origin
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body]))

  await cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: JSON.stringify({ title: '1 day is not marked as entered', body: 'Sunday 27 December', url: `${origin}/#/day/2026-12-27` }) })
  await expect.poll(shown).toEqual([['1 day is not marked as entered', 'Sunday 27 December']])
  await cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: 'not a message' })
  await expect.poll(shown).toEqual([['Anchor', 'Some past days may not be marked as entered.']])
})
