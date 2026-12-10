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
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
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

/** Takes the newest build, after the person has asked for it. */
export async function reloadToNewBuild(): Promise<void> {
  if ('serviceWorker' in navigator) {
    // The worker takes over as soon as it installs, so asking it to check
    // for itself is all that is needed before the reload.
    const reg = await navigator.serviceWorker.getRegistration().catch(() => null)
    await reg?.update().catch(() => undefined)
  }
  window.location.reload()
}
