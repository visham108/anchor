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
      .then(() => self.clients.claim()),
  )
})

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
          void caches.open(SHELL).then((c) => c.put(request, copy))
        }
        return res
      })
      .catch(async () => {
        const hit = await caches.match(request)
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

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting()
})
