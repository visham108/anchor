/**
 * Anchor's service worker.
 *
 * Two rules, because there are two kinds of file.
 *
 *   Hashed assets and fonts are immutable: their name changes when their
 *   contents do, so they are served from the cache first and fetched once.
 *   Everything else — the page itself, the manifest, version.json — is
 *   fetched first and only falls back to the cache when the network cannot
 *   answer, so a new build is never hidden behind an old page.
 *
 * Nothing here caches a response that is not a plain, successful GET of our
 * own origin: a partial response or an error page in the cache would be
 * worse than no cache at all. Type is served from this origin too, so there
 * is no font host to make an exception for.
 */

const VERSION = 'anchor-v2'
const SHELL = `${VERSION}-shell`
const ASSETS = `${VERSION}-assets`
const KEEP = new Set([SHELL, ASSETS])

/** The least that has to be there for Anchor to open with no network. */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './icons/icon-192.png',
  // Precached so that offline it answers with itself. Without it, the
  // navigation fallback below would hand back the app shell instead — the
  // one page where a wrong answer would be about privacy.
  './privacy.html',
  // Every face, not just the two the page preloads. Anchor sets Ekādaśī,
  // pāraṇa and Maṅgala Ārati on its main screen, and those marks live in the
  // latin-ext files; without them offline, the app's own vocabulary would
  // come back in a fallback face.
  './fonts/inter-latin.woff2',
  './fonts/inter-latin-ext.woff2',
  './fonts/cormorant-garamond-latin.woff2',
  './fonts/cormorant-garamond-latin-ext.woff2',
  './fonts/cormorant-garamond-italic-latin.woff2',
  './fonts/cormorant-garamond-italic-latin-ext.woff2',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL)
      // A missing file must not fail the whole install, so each is added on
      // its own and a failure is allowed to pass.
      .then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => !KEEP.has(n)).map((n) => caches.delete(n))))
      .then(() => forgetQueries())
      .then(() => caches.open(SHELL).then((c) => c.match('./index.html')))
      .then((page) => page && page.text().then(pruneAssets))
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  )
})

const ASSET_REF = /assets\/[A-Za-z0-9_.-]+\.(?:js|css|woff2?)/g

/**
 * Drops hashed assets the current build no longer uses, so the cache does not
 * grow with every release. It runs whenever a fresh copy of the page comes
 * in, since that is when a new release shows itself; this file rarely
 * changes, so its own activation is not enough. The build is read from the
 * page and the scripts it loads, which name every chunk they can load later
 * (the calendars among them). When anything cannot be read, nothing is
 * deleted: a cache a little too big is better than an app missing a file.
 */
async function pruneAssets(pageText) {
  const keep = new Set()
  const queue = [...new Set(pageText.match(ASSET_REF) ?? [])]
  if (!queue.length) return
  while (queue.length) {
    const name = queue.shift()
    if (keep.has(name)) continue
    keep.add(name)
    if (!name.endsWith('.js')) continue
    const res = (await caches.match(`./${name}`)) ?? (await fetch(`./${name}`))
    if (!res.ok) return
    for (const ref of (await res.text()).match(ASSET_REF) ?? []) if (!keep.has(ref)) queue.push(ref)
  }
  if (!keep.size) return
  const assets = await caches.open(ASSETS)
  for (const req of await assets.keys()) {
    const path = new URL(req.url).pathname
    if (!path.includes('/assets/')) continue
    const name = path.slice(path.lastIndexOf('/assets/') + 1)
    if (!keep.has(name)) await assets.delete(req)
  }
}

/** Pages cached with a query by earlier versions of this file go. */
async function forgetQueries() {
  const shell = await caches.open(SHELL)
  for (const req of await shell.keys()) if (new URL(req.url).search) await shell.delete(req)
}

/**
 * What a page is kept under: its path, never its query. A sign-in comes back
 * to ./?code=…, and that one-time code has no business on disk.
 */
function shellKey(url) {
  return `${url.origin}${url.pathname}`
}

/** A hashed asset's name changes with its contents, so it can be kept forever. */
function immutable(url) {
  // Our own fonts carry no content hash, but their names say which cut they
  // are: a different font would be a different file, so they keep forever.
  if (/\/fonts\/[^/]+\.woff2$/.test(url.pathname)) return true
  return /\/assets\/.+-[A-Za-z0-9_-]{8,}\.(js|css|woff2?)$/.test(url.pathname)
}

function cacheable(response) {
  return response && response.status === 200 && (response.type === 'basic' || response.type === 'cors')
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const ours = url.origin === self.location.origin
  if (!ours) return

  // version.json is how the running app learns a new build exists. Caching it
  // would be caching the answer to "is there anything newer?".
  if (url.pathname.endsWith('/version.json')) return

  if (immutable(url)) {
    event.respondWith(
      caches.match(request).then((hit) => hit ?? fetch(request).then((res) => {
        if (cacheable(res)) {
          const copy = res.clone()
          void caches.open(ASSETS).then((c) => c.put(request, copy))
        }
        return res
      })),
    )
    return
  }

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (cacheable(res) && ours) {
          const copy = res.clone()
          void caches.open(SHELL).then((c) => c.put(shellKey(url), copy))
          if (request.mode === 'navigate' && (res.headers.get('content-type') ?? '').includes('text/html')) {
            const page = res.clone()
            event.waitUntil(page.text().then(pruneAssets).catch(() => undefined))
          }
        }
        return res
      })
      .catch(async () => {
        const hit = await caches.match(shellKey(url))
        if (hit) return hit
        // A navigation that cannot be answered still has to open the app:
        // every route lives behind the hash, so index.html is the answer.
        if (request.mode === 'navigate') {
          const shell = await caches.match('./index.html')
          if (shell) return shell
        }
        return Response.error()
      }),
  )
})

/**
 * The daily reminder. A browser requires every push to show something, so a
 * message that cannot be read still says a plain true thing.
 */
self.addEventListener('push', (event) => {
  let said = {}
  try {
    said = event.data?.json() ?? {}
  } catch {
    // Not ours, or damaged on the way.
  }
  event.waitUntil(
    self.registration.showNotification(typeof said.title === 'string' ? said.title : 'Anchor', {
      body: typeof said.body === 'string' ? said.body : 'Some past days may not be marked as entered.',
      icon: './icons/icon-192.png',
      // One reminder at a time: a new one takes the place of the last.
      tag: 'unmarked-days',
      data: { url: said.url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  // Only ever a page of this app, whatever the message said.
  const home = self.registration.scope
  const asked = event.notification.data?.url
  const url = typeof asked === 'string' && asked.startsWith(home) ? asked : home
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async (open) => {
      const page = open.find((c) => c.url.startsWith(home))
      if (!page) return self.clients.openWindow(url)
      await page.focus()
      return page.navigate(url).catch(() => self.clients.openWindow(url))
    }),
  )
})
