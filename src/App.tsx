import { useEffect, useState } from 'react'
import { HashRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ChartNoAxesColumnIncreasing, Feather, SlidersHorizontal } from 'lucide-react'
import { Mark } from './components/ui'
import { Palette } from './components/Palette'
import { Today } from './pages/Today'
import { Journal } from './pages/Journal'
import { Insights } from './pages/Insights'
import { SettingsPage } from './pages/Settings'
import { useStore } from './state/store'
import { useToast } from './state/toasts'
import { reloadToNewBuild, watchForUpdates } from './lib/updates'

/** The theme choice reaches the document, so `light-dark()` can resolve it. */
function Theme() {
  const { config } = useStore()
  useEffect(() => {
    const root = document.documentElement
    if (config.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = config.theme
  }, [config.theme])
  return null
}

/**
 * A new build is offered, never imposed: a reload in the middle of writing a
 * note would lose the sentence, so the choice is the person's.
 */
function NewBuild() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const watch = watchForUpdates(() => setReady(true))
    return () => watch.stop()
  }, [])
  if (!ready) return null
  return (
    <div className="newbuild" role="status">
      <span>A newer Anchor is ready.</span>
      <button type="button" onClick={() => void reloadToNewBuild()}>Reload</button>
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
      <nav className="rail" aria-label="Anchor">
        <span className="brand" title="Anchor">
          <Mark size={34} />
        </span>
        <Tab to="/" match={['/', '/day']} label="Today">
          <MalaIcon />
        </Tab>
        <Tab to="/journal" match={['/journal']} label="Journal">
          <Feather className="navIcon" aria-hidden="true" />
        </Tab>
        <Tab to="/insights" match={['/insights']} label="Insights">
          <ChartNoAxesColumnIncreasing className="navIcon" aria-hidden="true" />
        </Tab>
        <span className="spacer" />
        <Tab to="/settings" match={['/settings']} label="Settings">
          <SlidersHorizontal className="navIcon" aria-hidden="true" />
        </Tab>
      </nav>

      <main className="main">
        {!ready ? (
          <div className="waiting">
            <Mark size={44} />
            <p role="status">{saveNote}</p>
          </div>
        ) : (
          <Routes>
            <Route path="/" element={<Today />} />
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
