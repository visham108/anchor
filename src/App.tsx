import { useEffect, useState } from 'react'
import { HashRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { BookOpen, CalendarCheck, ChartNoAxesColumn, Settings as Cog } from 'lucide-react'
import { Mark } from './components/ui'
import { Palette } from './components/Palette'
import { Today } from './pages/Today'
import { Journal } from './pages/Journal'
import { Insights } from './pages/Insights'
import { SettingsPage } from './pages/Settings'
import { useStore } from './state/store'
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
      {label}
    </Link>
  )
}

function Shell() {
  const { ready, saveNote } = useStore()
  return (
    <div className="app">
      <Theme />
      <Palette />
      <NewBuild />
      <nav className="rail" aria-label="Anchor">
        <span className="mark">
          <Mark />
        </span>
        <Tab to="/" match={['/', '/day']} label="Today">
          <CalendarCheck aria-hidden="true" />
        </Tab>
        <Tab to="/journal" match={['/journal']} label="Journal">
          <BookOpen aria-hidden="true" />
        </Tab>
        <Tab to="/insights" match={['/insights']} label="Insights">
          <ChartNoAxesColumn aria-hidden="true" />
        </Tab>
        <span className="spacer" />
        <Tab to="/settings" match={['/settings']} label="Settings">
          <Cog aria-hidden="true" />
        </Tab>
      </nav>

      <main className="main">
        {!ready ? (
          <section className="band">
            <div className="wrap">
              <p className="lab" role="status">{saveNote}</p>
            </div>
          </section>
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
