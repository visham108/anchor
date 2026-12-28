import { useCallback, useEffect, useRef, useState } from 'react'
import { HashRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ChartNoAxesColumnIncreasing, Feather, House, Moon, RotateCw, SlidersHorizontal, Sun } from 'lucide-react'
import { Mark } from './components/ui'
import { Palette } from './components/Palette'
import { Home } from './pages/Home'
import { Today } from './pages/Today'
import { Journal } from './pages/Journal'
import { Insights } from './pages/Insights'
import { SettingsPage } from './pages/Settings'
import { useStore } from './state/store'
import { useToast } from './state/toasts'
import { isNewest, justRefreshed, refresh, watchForUpdates } from './lib/updates'

/** The page colour behind each theme, for the browser's and phone's chrome. */
const CHROME = { light: '#f3f4f8', dark: '#0a0f1e' } as const

/**
 * The theme choice reaches the document, so `light-dark()` can resolve it,
 * and the browser's own bar follows it rather than the device's setting.
 */
function Theme() {
  const { config } = useStore()
  useEffect(() => {
    const root = document.documentElement
    if (config.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = config.theme
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      const own = meta.media.includes('light') ? CHROME.light : CHROME.dark
      meta.content = config.theme === 'system' ? own : CHROME[config.theme]
    }
  }, [config.theme])
  return null
}

/** Whether the device itself asks for dark, kept current as it changes. */
function useDeviceDark(): boolean {
  const query = '(prefers-color-scheme: dark)'
  const [dark, setDark] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const m = window.matchMedia?.(query)
    if (!m) return
    const on = () => setDark(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return dark
}

/**
 * Light or dark in one tap, from any page. It flips what is on the screen;
 * "Match the device" stays a choice in Settings.
 */
function ThemeSwitch() {
  const { config, setConfig } = useStore()
  const deviceDark = useDeviceDark()
  const dark = config.theme === 'system' ? deviceDark : config.theme === 'dark'
  const next = dark ? 'light' : 'dark'
  return (
    <button
      type="button"
      className="cornerBtn"
      aria-label={`Switch to the ${next} theme`}
      title={`Switch to the ${next} theme`}
      onClick={() => setConfig((c) => ({ ...c, theme: next }))}
    >
      {dark ? <Sun className="navIcon" aria-hidden="true" /> : <Moon className="navIcon" aria-hidden="true" />}
    </button>
  )
}

/** Refreshes, or says why not. `busy` while the last changes are being sent. */
function useRefresh(): { busy: boolean; go: () => void } {
  const { settle } = useStore()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const go = useCallback(() => {
    setBusy(true)
    void refresh(settle).then((why) => {
      if (why == null) return
      setBusy(false)
      toast.show(why)
    })
  }, [settle, toast])
  return { busy, go }
}

function RefreshButton() {
  const { busy, go } = useRefresh()
  return (
    <button type="button" className="cornerBtn" aria-label="Refresh Anchor" title="Refresh Anchor" aria-busy={busy} disabled={busy} onClick={go}>
      <RotateCw className={busy ? 'navIcon turning' : 'navIcon'} aria-hidden="true" />
    </button>
  )
}

/** After a refresh, says that it worked, and only when it did. */
function Refreshed() {
  const { ready, backend } = useStore()
  const toast = useToast()
  const asked = useRef<boolean | null>(null)
  useEffect(() => {
    asked.current ??= justRefreshed()
    if (!ready || !asked.current) return
    asked.current = false
    void isNewest().then((newest) => {
      if (newest == null || backend.fresh?.() === false) toast.show('Your account could not be reached. This is the copy on this device.')
      // Not the newest yet: the offer to reload is on screen and says so.
      else if (newest) toast.show('Refreshed. Anchor is up to date.')
    })
  }, [ready, backend, toast])
  return null
}

/**
 * A new build is offered, never imposed: a reload in the middle of writing a
 * note would lose the sentence, so the choice is the person's.
 */
function NewBuild() {
  const [ready, setReady] = useState(false)
  const { busy, go } = useRefresh()
  useEffect(() => {
    const watch = watchForUpdates(() => setReady(true))
    return () => watch.stop()
  }, [])
  if (!ready) return null
  return (
    <div className="newbuild" role="status">
      <span>A newer Anchor is ready.</span>
      <button type="button" disabled={busy} onClick={go}>Reload</button>
    </div>
  )
}

function Tab({ to, match, label, children }: {
  to: string
  match: string[]
  label: string
  children: React.ReactNode
}) {
  const { pathname } = useLocation()
  const on = match.some((m) => pathname === m || pathname.startsWith(`${m}/`))
  return (
    <Link to={to} aria-current={on ? 'page' : undefined}>
      {children}
      <span>{label}</span>
    </Link>
  )
}

/** Today's icon is a small mālā: the day is the round of beads. */
function MalaIcon() {
  const beads = Array.from({ length: 9 }, (_, i) => {
    const a = ((i + 0.5) / 9) * 2 * Math.PI * (300 / 360) + (Math.PI * 2 * 30) / 360 - Math.PI / 2
    return [12 + 8 * Math.cos(a), 13 + 8 * Math.sin(a)] as const
  })
  return (
    <svg viewBox="0 0 24 24" className="navIcon" aria-hidden="true">
      {beads.map(([x, y], i) => <circle key={i} cx={x.toFixed(2)} cy={y.toFixed(2)} r="1.55" />)}
      <circle cx="12" cy="5" r="2.1" className="head" />
    </svg>
  )
}

/** Says once that a box was added to an older record, so it is not a surprise. */
function NewBoxes() {
  const { addedBoxes } = useStore()
  const toast = useToast()
  useEffect(() => {
    if (!addedBoxes.length) return
    const names = addedBoxes.join(', ')
    toast.show(`New ${addedBoxes.length === 1 ? 'box' : 'boxes'} added: ${names}. Turn ${addedBoxes.length === 1 ? "it" : "them"} off in Settings if not needed.`)
  }, [addedBoxes, toast])
  return null
}

function Shell() {
  const { ready, saveNote } = useStore()
  return (
    <div className="app">
      <Theme />
      <NewBoxes />
      <Palette />
      <NewBuild />
      <Refreshed />
      <nav className="rail" aria-label="Anchor">
        <span className="brand" title="Anchor">
          <Mark size={34} />
        </span>
        <Tab to="/" match={['/']} label="Home">
          <House className="navIcon" aria-hidden="true" />
        </Tab>
        <Tab to="/today" match={['/today', '/day']} label="Today">
          <MalaIcon />
        </Tab>
        <Tab to="/journal" match={['/journal']} label="Journal">
          <Feather className="navIcon" aria-hidden="true" />
        </Tab>
        <Tab to="/insights" match={['/insights']} label="Insights">
          <ChartNoAxesColumnIncreasing className="navIcon" aria-hidden="true" />
        </Tab>
        <span className="spacer" />
        <span className="corner inRail">
          <RefreshButton />
          <ThemeSwitch />
        </span>
        <Tab to="/settings" match={['/settings']} label="Settings">
          <SlidersHorizontal className="navIcon" aria-hidden="true" />
        </Tab>
      </nav>

      <main className="main">
        <div className="corner onPage">
          <RefreshButton />
          <ThemeSwitch />
        </div>
        {!ready ? (
          <div className="waiting">
            <Mark size={44} />
            <p role="status">{saveNote}</p>
          </div>
        ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/today" element={<Today />} />
            <Route path="/day/:date" element={<Today />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/journal/:id" element={<Journal />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
    </div>
  )
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  )
}
