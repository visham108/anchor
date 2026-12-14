import { expect, test } from '@playwright/test'
import { unfold } from './fold'

/**
 * Anchor has to be installable and it has to open with no network. Both are
 * claims about files on the server and about a service worker, so both are
 * checked against the built site rather than reasoned about.
 */

test('the manifest describes an installable app', async ({ request, page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  expect(href).toBe('./manifest.webmanifest')

  const res = await request.get('/manifest.webmanifest')
  expect(res.status()).toBe(200)
  const m = JSON.parse(await res.text()) as {
    name: string
    short_name: string
    start_url: string
    scope: string
    display: string
    icons: { src: string; sizes: string; type: string; purpose?: string }[]
  }

  expect(m.name).toBe('Anchor')
  expect(m.short_name).toBe('Anchor')
  expect(m.display).toBe('standalone')
  // Relative, so the same build installs from any path.
  expect(m.start_url.startsWith('./')).toBe(true)
  expect(m.scope).toBe('./')

  // Chromium asks for a 192 and a 512, and a maskable icon is what keeps the
  // mark off a letterboxed white square on Android.
  const sizes = m.icons.map((i) => i.sizes)
  expect(sizes).toContain('192x192')
  expect(sizes).toContain('512x512')
  expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true)
})

test('every icon the manifest names is really there', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest')
  const m = JSON.parse(await res.text()) as { icons: { src: string; type: string }[] }

  for (const icon of m.icons) {
    const file = await request.get(`/${icon.src.replace(/^\.\//, '')}`)
    expect(file.status(), icon.src).toBe(200)
    expect(file.headers()['content-type'], icon.src).toContain('png')
    // A PNG starts with these eight bytes. An HTML error page served with the
    // wrong type would otherwise pass as an icon.
    const head = (await file.body()).subarray(0, 8)
    expect([...head], icon.src).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  }
})

test('the icons in the page head are there too', async ({ page, request }) => {
  await page.goto('/')
  for (const sel of ['link[rel=icon]', 'link[rel=apple-touch-icon]']) {
    const href = await page.locator(sel).getAttribute('href')
    expect(href, sel).toBeTruthy()
    const file = await request.get(`/${(href as string).replace(/^\.\//, '')}`)
    expect(file.status(), href as string).toBe(200)
  }
})

test('the build writes a version the app can poll', async ({ request }) => {
  const res = await request.get('/version.json')
  expect(res.status()).toBe(200)
  const body = JSON.parse(await res.text()) as { build?: unknown; at?: unknown }
  expect(typeof body.build).toBe('string')
  expect(typeof body.at).toBe('string')
})

test('the privacy page stands on its own', async ({ page }) => {
  await page.goto('/privacy.html')
  await expect(page.getByRole('heading', { name: 'What happens to your data' })).toBeVisible()
  // The claim that matters: it must say the record is local.
  await expect(page.locator('body')).toContainText('on your device')
})

test('the service worker takes over and the app opens offline', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)

  // The worker is registered on `load`, so wait for it rather than for a time.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))

  // A page that was open before the worker activated is not controlled by it
  // until it is loaded again. Offline matters only for the second visit.
  await page.reload()
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 })
    .toBe(true)

  await context.setOffline(true)
  try {
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
    // And it is the app, not a shell: the navigation still has its tabs.
    await expect(page.getByRole('link', { name: 'Journal' })).toBeVisible()

    // A hash route offline is the same document, so it has to work as well.
    await page.goto('/#/today')
    await unfold(page)
    await expect(page.getByLabel('Woke at')).toBeVisible()
    await page.goto('/#/insights')
    await expect(page.getByRole('heading', { name: 'Insights', level: 1 })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})

test('the worker leaves version.json alone', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()

  // Nothing about the update check may be cached: the one question the app
  // asks the network is whether there is anything newer than what it cached.
  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    for (const name of names) {
      const cache = await caches.open(name)
      const keys = await cache.keys()
      if (keys.some((r) => r.url.includes('version.json'))) return true
    }
    return false
  })
  expect(cached).toBe(false)
})

test('a newer build is offered, not imposed', async ({ page, request }) => {
  // The first answer is the build the app is; every answer after it is a
  // different one, which is exactly the situation a deploy creates.
  const own = (JSON.parse(await (await request.get('/version.json')).text()) as { build: string }).build
  let asked = 0
  await page.route('**/version.json*', async (route) => {
    asked += 1
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({ build: asked === 1 ? own : 'second', at: new Date().toISOString() }),
    })
  })

  await page.goto('/#/journal')
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
  await expect.poll(() => asked).toBeGreaterThan(0)

  // Nothing yet: one reading is not a difference.
  await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0)

  // Coming back to the tab is when the app looks again.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('A newer Anchor is ready.')).toBeVisible()

  // And it is an offer: the page has not moved.
  expect(new URL(page.url()).hash).toBe('#/journal')

  // The reload brings the build the server really has, which is the app's own.
  await page.unroute('**/version.json*')
  await page.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
  // Reloaded onto the new build, so there is nothing left to offer.
  await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0)
})

test('an app opened before a new build is out offers it on its first reading', async ({ page }) => {
  // As after an offline launch: the very first answer is already newer.
  await page.route('**/version.json*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'cache-control': 'no-store' },
    body: JSON.stringify({ build: 'newer-than-this-bundle', at: new Date().toISOString() }),
  }))
  await page.goto('/#/journal')
  await expect(page.getByText('A newer Anchor is ready.')).toBeVisible()
})

test('the sign-in return address is never kept in the offline cache', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  // Controlled now, come back the way a sign-in does.
  await page.goto('/?code=synthetic-review-code#/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect.poll(async () => page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(r.url)
    return urls
  })).toEqual(expect.arrayContaining([expect.stringMatching(/\/$/)]))
  const withCode = await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      for (const r of await (await caches.open(name)).keys()) if (r.url.includes('code=')) return r.url
    }
    return null
  })
  expect(withCode).toBeNull()
})

test('assets the current build no longer uses are pruned from the cache', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  // A chunk from a release long gone, still sitting in the cache.
  await page.evaluate(async () => {
    const name = (await caches.keys()).find((n) => n.endsWith('-assets'))!
    await (await caches.open(name)).put(new URL('./assets/old-release-AbCdEf12.js', location.href).href, new Response('// old'))
  })
  await page.reload()
  await expect.poll(async () => page.evaluate(async () => {
    const name = (await caches.keys()).find((n) => n.endsWith('-assets'))!
    const urls = (await (await caches.open(name)).keys()).map((r) => r.url)
    return { old: urls.some((u) => u.includes('old-release')), current: urls.some((u) => /assets\/index-/.test(u)) }
  })).toEqual({ old: false, current: true })
})
