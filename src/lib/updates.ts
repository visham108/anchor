/**
 * Knowing when there is a newer Anchor.
 *
 * The build writes `version.json` with a build id, and builds the same id
 * into the bundle. The running app reads the file at launch, when the tab
 * comes back to the front, and every half hour, and compares it with its
 * own. A difference means a new build is live; the app says so and offers to
 * reload, rather than reloading under someone who is mid-sentence in a note.
 *
 * The check is deliberately separate from the service worker: a worker knows
 * when its own script changed, which is not the same as the app having
 * changed, and a page can be open for days.
 */

const EVERY = 30 * 60 * 1000

export interface VersionWatch {
  stop(): void
}

async function readBuild(): Promise<string | null> {
  try {
    // `no-store`, or the check could be answered from the cache it is meant
    // to see past.
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(8_000) })
    if (!res.ok) return null
    const body: unknown = await res.json()
    const build = (body as { build?: unknown }).build
    return typeof build === 'string' ? build : null
  } catch {
    // Offline is not news.
    return null
  }
}

/**
 * Watches for a new build. `onNew` is called once, with the new build id, and
 * not again — one offer is enough, and the offer stays on screen.
 */
export function watchForUpdates(onNew: (build: string) => void): VersionWatch {
  // The build this bundle is. Without it, the first reading would have to be
  // taken on trust, and after an offline launch that reading may already be
  // the next build.
  let current: string | null = typeof __ANCHOR_BUILD__ === 'string' ? __ANCHOR_BUILD__ : null
  let told = false
  let timer: ReturnType<typeof setInterval> | null = null

  async function check() {
    const build = await readBuild()
    if (!build) return
    if (current == null) {
      current = build
      return
    }
    if (build !== current && !told) {
      told = true
      onNew(build)
    }
  }

  const onVisible = () => { if (document.visibilityState === 'visible') void check() }

  void check()
  timer = setInterval(() => void check(), EVERY)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)

  return {
    stop() {
      if (timer) clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    },
  }
}

/**
 * Registers the service worker. Does nothing where there is none to register
 * — a dev server, an unsupported browser, or a page served over plain HTTP.
 */
export function registerWorker(): void {
  if (!('serviceWorker' in navigator)) return
  if (!import.meta.env.PROD) return
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // A failed registration costs nothing: the app runs without it.
    })
  })
}

/** Whether this is the newest Anchor; null when it could not be asked. */
export async function isNewest(): Promise<boolean | null> {
  const build = await readBuild()
  return build == null ? null : build === __ANCHOR_BUILD__
}

/** Notes being written that hold files not yet saved: a reload would lose those. */
const unsaved = new Set<object>()

export function holdUnsavedFiles(note: object, holds: boolean): void {
  if (holds) unsaved.add(note)
  else unsaved.delete(note)
}

/** Left for the page that comes up after a refresh, so it can say how it went. */
const ASKED = 'anchor-refreshed'

export function justRefreshed(): boolean {
  try {
    const asked = sessionStorage.getItem(ASKED) != null
    sessionStorage.removeItem(ASKED)
    return asked
  } catch {
    return false
  }
}

/** The longest a refresh waits for saves to go out; what is left waits its turn on the device. */
const PATIENCE = 4_000

/**
 * Starts Anchor afresh, when the person asks: the newest build, and the record
 * as the account has it now. An app on a phone's home screen has no reload
 * button of its own. Says why when it would do harm or no good; otherwise the
 * page goes.
 */
export async function refresh(settle: () => Promise<void>): Promise<string | null> {
  if (unsaved.size) return 'Save your note first. A refresh would lose the files you attached to it.'
  if ((await isNewest()) == null) return 'Anchor could not be reached, so there is nothing new to bring in. Your record is still on this device.'
  const worker = async () => {
    if (!('serviceWorker' in navigator)) return
    // The worker takes over as soon as it installs, so asking it to check
    // for itself is all that is needed before the reload.
    const reg = await navigator.serviceWorker.getRegistration()
    await reg?.update()
  }
  await Promise.race([
    Promise.allSettled([settle(), worker()]),
    new Promise((done) => setTimeout(done, PATIENCE)),
  ])
  // A file may have been attached while that was going on.
  if (unsaved.size) return 'Save your note first. A refresh would lose the files you attached to it.'
  try {
    sessionStorage.setItem(ASKED, '1')
  } catch {
    // Then it refreshes without saying so.
  }
  window.location.reload()
  return null
}
