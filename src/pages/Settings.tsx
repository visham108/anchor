import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, Download, Upload } from 'lucide-react'
import { Seg } from '../components/ui'
import { Block, Field, sectionId } from '../components/settingsParts'
import { ConnectedApps } from '../components/ConnectedApps'
import { Reminders } from '../components/Reminders'
import { hm } from '../lib/date'
import { describeExport, exportFiles } from '../lib/export'
import { isAnchorSpreadsheet, previewImport, previewNotes, SOURCE_NAMES, type ImportPreview } from '../lib/import/detect'
import { isPdf, isZip, looksLikeJourneyFiles, readJourneyFiles, readJourneyPages, unzipJourney } from '../lib/import/journey'
import { applyPlan } from '../lib/import/merge'
import { useStore } from '../state/store'
import { useSession } from '../state/session'
import { useToast } from '../state/toasts'
import { LocalBackend } from '../lib/backends/localBackend'
import { SupabaseBackend } from '../lib/backends/supabaseBackend'
import { carryDeclined, carryIsEmpty, declineCarry, describeCarry, planCarry, type CarryPlan } from '../lib/carry'
import type { Snapshot } from '../lib/backends/types'
import type { Refused } from '../lib/backends/outbox'
import { JAPA_ID } from '../lib/day'
import {
  CATEGORIES, DEFAULT_ACTIVITIES, type Activity, type CategoryKey, type Config,
} from '../lib/types'
import { usePageTitle } from '../lib/title'
import { plural } from '../lib/plural'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function SettingsPage() {
  usePageTitle('Settings')
  const [params] = useSearchParams()
  const go = params.get('go')
  const store = useStore()
  const { activities, config, days, journal, backend, setConfig, setActivities, applySnapshot } = store

  const snapshot = useMemo<Snapshot>(
    () => ({ config, activities, days, journal }),
    [config, activities, days, journal],
  )

  // Other pages link straight to a section (#/settings?go=import).
  useEffect(() => {
    const title = go === 'import' ? 'Bring your history across' : go === 'reminders' ? 'Reminders' : null
    if (!title) return
    const el = document.getElementById(sectionId(title))
    el?.scrollIntoView({ block: 'start' })
    el?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }, [go])

  return (
    <div className="page settings">
      <header className="pageHead">
        <h1>Settings</h1>
        <p className="sub">How Anchor counts, what it asks of you, and where your record lives.</p>
      </header>

      <div className="setLayout">
        <Contents />
        <div className="sets">
          {/*
            Account first. It was sixth, three quarters of the way down a page
            that scrolls for several screens, which on a phone means signing in
            is a thing you have to already know is there. An offer you cannot
            find is not an offer.
          */}
          <Account />
          <ConnectedApps />
          <Reminders />
          <Boxes activities={activities} config={config} onChange={setActivities} />
          <Sadhana config={config} setConfig={setConfig} />
          <Week config={config} setConfig={setConfig} />
          <Appearance config={config} setConfig={setConfig} />
          <Bring snapshot={snapshot} applySnapshot={applySnapshot} setActivities={setActivities} setConfig={setConfig} />
          <Take snapshot={snapshot} />
          <Danger snapshot={snapshot} applySnapshot={applySnapshot} />
          <p className="lab setFoot">
            <span>{backend.describe()}</span>
            {/* Relative, so it resolves under whatever path Anchor is served
                from; the routes live behind the hash, so this is a real page
                and not a route. */}
            <a href="./privacy.html" target="_blank" rel="noopener noreferrer">
              What happens to your data
            </a>
          </p>
        </div>
      </div>
    </div>
  )
}

const SECTIONS = [
  'Account', 'AI apps', 'Reminders', 'The boxes', 'Sādhana', 'The week', 'Appearance',
  'Bring your history across', 'Take it with you', 'Danger',
]

/**
 * The page is long, so a wide screen keeps its contents beside it. These are
 * buttons, not links: the routes live behind the hash, and an in-page anchor
 * would be read as a route.
 */
function Contents() {
  const [here, setHere] = useState(SECTIONS[0])
  // A section picked from the list stays marked while the page scrolls to it,
  // even when it sits too near the end to reach the top of the screen.
  const picked = useRef(0)

  useEffect(() => {
    const seen = new Map<string, boolean>()
    const present = () => SECTIONS.filter((t) => document.getElementById(sectionId(t)))
    const mark = () => {
      if (Date.now() - picked.current < 1200) return
      // The last sections can never reach the band the observer watches, so
      // at the foot of the page the last one is the one being read.
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      const last = present().at(-1)
      if (atEnd && last) return setHere(last)
      const first = SECTIONS.find((t) => seen.get(sectionId(t)))
      if (first) setHere(first)
    }
    const watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting)
        mark()
      },
      { rootMargin: '-20% 0px -55% 0px' },
    )
    for (const t of present()) watch.observe(document.getElementById(sectionId(t))!)
    window.addEventListener('scroll', mark, { passive: true })
    return () => {
      watch.disconnect()
      window.removeEventListener('scroll', mark)
    }
  }, [])

  // On a narrow screen the list is one sideways row: keep the marked pill in view.
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const row = nav.current
    const on = row?.querySelector<HTMLElement>('[aria-current]')
    if (!row || !on || row.scrollWidth <= row.clientWidth) return
    const left = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2
    row.scrollTo({ left: Math.max(0, left), behavior: 'smooth' })
  }, [here])

  return (
    <nav className="setIndex" aria-label="Settings sections" ref={nav}>
      {SECTIONS.map((t) => (
        <button
          key={t}
          type="button"
          aria-current={here === t ? 'location' : undefined}
          onClick={() => {
            const el = document.getElementById(sectionId(t))
            if (!el) return
            picked.current = Date.now()
            setHere(t)
            el.scrollIntoView({ behavior: 'smooth', block: 'start' })
            el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
          }}
        >
          {t}
        </button>
      ))}
    </nav>
  )
}

/* ─────────────────────────────── boxes ─────────────────────────────── */

/** A box's minimums in a few words, for its folded line. */
function boxSays(a: Activity, config: Config): string {
  if (!a.enabled) return 'Not tracked'
  if (a.id === JAPA_ID) return `${hm(Math.round(config.japaRoundsTarget * config.minutesPerRound))}, from your rounds`
  return a.minWork === a.minOff ? `${hm(a.minWork)} every day` : `${hm(a.minWork)}, ${hm(a.minOff)} on a non-work day`
}

function Boxes({ activities, config, onChange }: {
  activities: Activity[]
  config: Config
  onChange: (next: Activity[]) => void
}) {
  const toast = useToast()
  const [opened, setOpened] = useState<string | null>(null)

  function edit(id: string, change: (a: Activity) => Activity) {
    onChange(activities.map((a) => (a.id === id ? change(a) : a)))
  }

  function move(id: string, by: -1 | 1) {
    const order = [...activities].sort((a, b) => a.position - b.position)
    const i = order.findIndex((a) => a.id === id)
    const j = i + by
    if (i < 0 || j < 0 || j >= order.length) return
    const swapped = [...order]
    swapped[i] = order[j]!
    swapped[j] = order[i]!
    onChange(swapped.map((a, k) => ({ ...a, position: k + 1 })))
  }

  const total = activities
    .filter((a) => a.enabled)
    .reduce((sum, a) => sum + (a.id === JAPA_ID ? Math.round(config.japaRoundsTarget * config.minutesPerRound) : a.minWork), 0)

  return (
    <Block
      title="The boxes"
      note="A minimum is a floor, not a target. Turn one off and it stops being asked for; the mālā and every count follow."
    >
      <div className="boxWrap">
      <ul className="boxes">
        <li className="boxHead" aria-hidden="true">
          <span />
          <span />
          <span>Box, and what it is</span>
          <span>Category</span>
          <span className="mins"><span>Work day</span><span>Non-work day</span></span>
          <span />
        </li>
        {[...activities].sort((a, b) => a.position - b.position).map((a, i, all) => (
          <li key={a.id} className={opened === a.id ? 'open' : undefined}>
            <label className="on">
              <input
                type="checkbox"
                checked={a.enabled}
                aria-label={`${a.name} is tracked`}
                onChange={(e) => edit(a.id, (x) => ({ ...x, enabled: e.target.checked }))}
              />
            </label>
            <span className="dot" style={{ background: `var(--${a.category})` }} />
            {/* Where the list is narrow, a box is this one line until it is opened. */}
            <button
              type="button"
              className="boxSum"
              aria-expanded={opened === a.id}
              onClick={() => setOpened((now) => (now === a.id ? null : a.id))}
            >
              <span>
                <b><span className="sr">Change </span>{a.name}</b>{' '}
                <small>{boxSays(a, config)}</small>
              </span>
              <ChevronDown size={18} aria-hidden="true" />
            </button>
            <span className="nd">
              <input
                className="nm"
                aria-label={`${a.name} name`}
                value={a.name}
                onChange={(e) => edit(a.id, (x) => ({ ...x, name: e.target.value }))}
              />
              <input
                className="ds"
                aria-label={`${a.name} description`}
                value={a.description}
                placeholder="What it is"
                onChange={(e) => edit(a.id, (x) => ({ ...x, description: e.target.value }))}
              />
            </span>
            <select
              aria-label={`${a.name} category`}
              value={a.category}
              onChange={(e) => edit(a.id, (x) => ({ ...x, category: e.target.value as CategoryKey }))}
            >
              {(Object.keys(CATEGORIES) as CategoryKey[]).map((k) => (
                <option key={k} value={k}>{CATEGORIES[k]}</option>
              ))}
            </select>
            {a.id === JAPA_ID ? (
              // Its minimum is the round target at the pace set under Sādhana.
              <span className="mins fromRounds cap">From your rounds</span>
            ) : (
              <span className="mins">
                <span className="ml" aria-hidden="true">Work day</span>
                <NumberInput
                  min={0} max={900} step={5}
                  label={`${a.name} work-day minimum in minutes`}
                  value={a.minWork}
                  onCommit={(minWork) => edit(a.id, (x) => ({ ...x, minWork }))}
                />
                <span className="ml" aria-hidden="true">Non-work day</span>
                <NumberInput
                  min={0} max={900} step={5}
                  label={`${a.name} non-work-day minimum in minutes`}
                  value={a.minOff}
                  onCommit={(minOff) => edit(a.id, (x) => ({ ...x, minOff }))}
                />
              </span>
            )}
            <span className="ord">
              <button type="button" className="ghost" aria-label={`Move ${a.name} up`} disabled={i === 0} onClick={() => move(a.id, -1)}>↑</button>
              <button type="button" className="ghost" aria-label={`Move ${a.name} down`} disabled={i === all.length - 1} onClick={() => move(a.id, 1)}>↓</button>
            </span>
          </li>
        ))}
      </ul>
      </div>

      <div className="row between">
        <span className="lab">A work day asks for {hm(total)} across {activities.filter((a) => a.enabled).length} boxes.</span>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            const before = activities.map((a) => ({ ...a }))
            onChange(DEFAULT_ACTIVITIES.map((a) => ({ ...a })))
            toast.show('The original boxes are back as they were', () => onChange(before))
          }}
        >
          Restore the original boxes
        </button>
      </div>
    </Block>
  )
}

/**
 * A number field that is saved when you leave it or press Enter, not on every
 * keystroke. While it has focus it holds exactly what was typed, empty
 * included, so clearing it and typing 25 gives 25 rather than 125.
 */
function NumberInput({ value, onCommit, min, max, step, label, decimals = 0 }: {
  value: number
  onCommit: (n: number) => void
  min: number
  max: number
  step: number
  label: string
  /** Places kept after the point; 0 for whole numbers. */
  decimals?: number
}) {
  const [text, setText] = useState<string | null>(null)
  function commit() {
    if (text == null) return
    const n = Number(text)
    setText(null)
    if (text.trim() === '' || !Number.isFinite(n)) return
    const f = 10 ** decimals
    const v = Math.min(max, Math.max(min, Math.round(n * f) / f))
    if (v !== value) onCommit(v)
  }
  return (
    <input
      type="number" inputMode={decimals ? 'decimal' : 'numeric'}
      min={min} max={max} step={step}
      aria-label={label}
      value={text ?? String(value)}
      onFocus={(e) => setText(e.target.value)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setText(null)
      }}
    />
  )
}

/* ───────────────────────────── preferences ──────────────────────────── */

type ConfigSetter = (change: (c: Config) => Config) => void

function Sadhana({ config, setConfig }: { config: Config; setConfig: ConfigSetter }) {
  return (
    <Block title="Sādhana" note="What the score asks for. Nothing here can take a category above 100.">
      <div className="grid2">
        <Field label="Service is counted as" note="A temple devotee is asked for six hours; a gṛhastha for one.">
          <Seg
            label="Devotee type"
            value={config.devoteeType}
            options={[{ value: 'temple', label: 'Temple' }, { value: 'grhastha', label: 'Gṛhastha' }]}
            onChange={(devoteeType) => setConfig((c) => ({ ...c, devoteeType }))}
          />
        </Field>

        <Field label="Rounds that score 100" note={`The japa box asks for the same: ${hm(Math.round(config.japaRoundsTarget * config.minutesPerRound))} on a regular day.`}>
          <NumberInput
            min={1} max={200} step={1}
            label="Rounds that score 100 on a regular day"
            value={config.japaRoundsTarget}
            onCommit={(japaRoundsTarget) => setConfig((c) => ({ ...c, japaRoundsTarget }))}
          />
        </Field>

        <Field label="Rounds on Ekādaśī" note={`At ${config.minutesPerRound} minutes a round, the box asks for ${hm(Math.round(config.japaEkadasiRounds * config.minutesPerRound))}.`}>
          <NumberInput
            min={1} max={200} step={1}
            label="Rounds that score 100 on Ekādaśī"
            value={config.japaEkadasiRounds}
            onCommit={(japaEkadasiRounds) => setConfig((c) => ({ ...c, japaEkadasiRounds }))}
          />
        </Field>

        <Field label="Minutes a round" note="The link between a round count and the japa box.">
          <NumberInput
            min={1} max={60} step={0.5} decimals={2}
            label="Minutes a round"
            value={config.minutesPerRound}
            onCommit={(minutesPerRound) => setConfig((c) => ({ ...c, minutesPerRound }))}
          />
        </Field>

        <Field label="How long your ārati runs" note="Ticking Maṅgala Ārati puts this in the Ārati box. Type over it any time; the toggle only takes back what it put there.">
          <NumberInput
            min={0} max={900} step={5}
            label="Minutes an ārati runs"
            value={config.aratiMinutes}
            onCommit={(aratiMinutes) => setConfig((c) => ({ ...c, aratiMinutes }))}
          />
        </Field>

        <Field label="Immersion is measured against" note="The whole day, or only the hours you were awake.">
          <Seg
            label="Immersion basis"
            value={config.immersionBasis}
            options={[{ value: 'day', label: 'The full 24' }, { value: 'waking', label: 'Waking hours' }]}
            onChange={(immersionBasis) => setConfig((c) => ({ ...c, immersionBasis }))}
          />
        </Field>

        <Field label="Mark Ekādaśī automatically" note="The Vaiṣṇava calendar sets the default. Your choice on a date always wins.">
          <Seg
            label="Automatic Ekādaśī"
            value={config.autoEkadasi ? 'on' : 'off'}
            options={[{ value: 'on', label: 'Yes' }, { value: 'off', label: 'No' }]}
            onChange={(v) => setConfig((c) => ({ ...c, autoEkadasi: v === 'on' }))}
          />
        </Field>
      </div>
    </Block>
  )
}

function Week({ config, setConfig }: { config: Config; setConfig: ConfigSetter }) {
  return (
    <Block
      title="The week"
      note="A non-work day asks for the non-work minimums. Any single date can still be set either way on Today."
    >
      <div className="days7">
        {WEEKDAYS.map((name, i) => {
          const on = config.offDays.includes(i)
          return (
            <button
              key={name}
              type="button"
              className="ghost"
              aria-pressed={on}
              onClick={() => setConfig((c) => ({
                ...c,
                offDays: on ? c.offDays.filter((d) => d !== i) : [...c.offDays, i].sort(),
              }))}
            >
              {name.slice(0, 3)}
            </button>
          )
        })}
      </div>
      <span className="cap">
        {config.offDays.length === 0
          ? 'Every day is a work day.'
          : `Non-work: ${config.offDays.map((d) => WEEKDAYS[d]).join(', ')}.`}
      </span>
    </Block>
  )
}

function Appearance({ config, setConfig }: { config: Config; setConfig: ConfigSetter }) {
  return (
    <Block title="Appearance">
      <Seg
        label="Theme"
        value={config.theme}
        options={[
          { value: 'system', label: 'Match the device' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
        onChange={(theme) => setConfig((c) => ({ ...c, theme }))}
      />
    </Block>
  )
}

/* ────────────────────────────── bring in ────────────────────────────── */

/** The settings a Daily Timebox file carries, as Anchor keeps them, where they differ. */
function settingsChange(s: NonNullable<ImportPreview['settings']>, config: Config): Partial<Config> {
  const out: Partial<Config> = {}
  if (s.offDays) {
    const days = [...new Set(s.offDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    if (days.join() !== [...config.offDays].sort().join()) out.offDays = days
  }
  if (s.japaEkadasiMinutes && config.minutesPerRound > 0) {
    // The old app asked Ekādaśī japa in minutes; Anchor asks rounds.
    const rounds = Math.min(200, Math.max(1, Math.round(s.japaEkadasiMinutes / config.minutesPerRound)))
    if (rounds !== config.japaEkadasiRounds) out.japaEkadasiRounds = rounds
  }
  return out
}

function describeSettings(c: Partial<Config>): string {
  const parts: string[] = []
  if (c.offDays) parts.push(c.offDays.length ? `${c.offDays.map((d) => WEEKDAYS[d]?.slice(0, 3)).join(', ')} as non-work days` : 'no non-work days')
  if (c.japaEkadasiRounds) parts.push(`${c.japaEkadasiRounds} rounds on Ekādaśī`)
  return parts.join('; ')
}

function Bring({ snapshot, applySnapshot, setActivities, setConfig }: {
  snapshot: Snapshot
  applySnapshot: (s: Snapshot) => Promise<void>
  setActivities: (next: Activity[]) => void
  setConfig: (fn: (c: Config) => Config) => void
}) {
  const toast = useToast()
  const { calendar, backend, mergeIn } = useStore()
  const [takeSettings, setTakeSettings] = useState(false)
  const [reading, setReading] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [problem, setProblem] = useState('')
  const [takeBoxes, setTakeBoxes] = useState(false)

  /** A Journey ZIP or PDF: read as bytes, and slowly enough to say so. */
  async function readJournal(file: File, head: Uint8Array): Promise<boolean> {
    if (!isZip(head) && !isPdf(head)) return false
    setReading(`Reading ${file.name}…`)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let imp
      if (isZip(head)) {
        const files = await unzipJourney(bytes)
        if (!looksLikeJourneyFiles(files)) {
          setProblem(`${file.name} is a ZIP, but not a Journey export. Anchor reads Journey's ZIP of entries and photos.`)
          return true
        }
        imp = await readJourneyFiles(files)
      } else {
        const { readPdfPages } = await import('../lib/import/journeyPdf')
        const pages = await readPdfPages(bytes, (n, of) => setReading(`Reading ${file.name}: page ${n} of ${of}…`))
        imp = await readJourneyPages(pages)
        if (!imp.entries.length) {
          setProblem(`${file.name} is a PDF, but Anchor found no dated Journey entries in it.`)
          return true
        }
      }
      setPreview(previewNotes(file.name, imp, snapshot.journal))
    } finally {
      setReading('')
    }
    return true
  }

  async function read(file: File) {
    setProblem('')
    setPreview(null)
    try {
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
      if (await readJournal(file, head)) return
      const text = await file.text()
      if (isAnchorSpreadsheet(text)) {
        setProblem(`${file.name} is one of Anchor's spreadsheets. They are for reading the record elsewhere and leave out what a restore needs; to bring a record back, use the backup file (anchor-backup-….json).`)
        return
      }
      const auto = snapshot.config.autoEkadasi && calendar
      const found = previewImport(file.name, text, snapshot.days, {
        isEkadasi: auto ? (d) => calendar.isEkadasi(d) : undefined,
      })
      if (!found) {
        setProblem(`${file.name} is not a file Anchor knows. It reads its own backups, a Sādhana tracker CSV, a Daily Timebox JSON export, and Journey's ZIP or PDF export.`)
        return
      }
      setTakeBoxes(false)
      setTakeSettings(false)
      setPreview(found)
    } catch (e) {
      setProblem(`${file.name} could not be read: ${e instanceof Error ? e.message : 'unknown reason'}`)
    }
  }

  async function apply() {
    if (!preview) return
    // The preview goes the moment it is acted on, and before the write is
    // awaited. Clearing it afterwards would mean a stale preview sits on
    // screen for the length of the write — and worse, that a second file
    // dropped during the write has its preview wiped by this one finishing.
    const taking = preview
    setPreview(null)

    const before: Snapshot = { ...snapshot, days: { ...snapshot.days }, activities: snapshot.activities.map((a) => ({ ...a })) }

    if (taking.mode === 'notes' && taking.notes) {
      // The pictures first, so no note is ever shown without its photos.
      await backend.savePhotos(taking.notes.photos)
      await mergeIn([], taking.notes.entries)
    } else if (taking.mode === 'replace' && taking.snapshot) {
      await applySnapshot(taking.snapshot)
    } else if (taking.plan) {
      await applySnapshot({ ...snapshot, days: applyPlan(snapshot.days, taking.plan) })
      if (takeBoxes && taking.activities) setActivities(taking.activities.map((a) => ({ ...a })))
      if (takeSettings && taking.settings) {
        const change = settingsChange(taking.settings, snapshot.config)
        setConfig((c) => ({ ...c, ...change }))
      }
    }

    const config = snapshot.config
    // The file's name is in the preview; a toast is a short pill, and a long
    // unbroken name wraps it to three lines on a phone.
    toast.show(`Brought in your ${SOURCE_NAMES[taking.kind].replace(/^an? /, '')}`, () => {
      void applySnapshot(before)
      if (takeSettings) setConfig(() => config)
    })
  }

  return (
    <Block
      title="Bring your history across"
      note="Nothing is written until you have read what it would do. Everything can be undone straight afterwards."
    >
      <div className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const file = e.dataTransfer.files[0]
          if (file) void read(file)
        }}
      >
        <Upload size={18} aria-hidden="true" />
        <span className="dropSay">Drop a file here, or</span>
        <button type="button" onClick={() => input.current?.click()}>Choose a file</button>
        <input
          ref={input}
          type="file"
          accept=".json,.csv,.zip,.pdf,application/json,text/csv,application/zip,application/pdf"
          aria-label="A file to bring in"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void read(file)
            e.target.value = ''
          }}
        />
      </div>

      {reading && <p className="cap" role="status">{reading}</p>}
      {problem && <p className="warn" role="alert">{problem}</p>}

      {preview && (
        <div className="prev">
          <h4>{preview.fileName} is {SOURCE_NAMES[preview.kind]}</h4>
          <p className="big">It {preview.summary}.</p>

          {preview.notes?.source === 'pdf' && preview.notes.photoCount > 0 && (
            <p className="cap">
              A PDF holds its photos at the size they were printed. Journey's ZIP export holds the originals;
              bringing it in afterwards puts them in place of these.
            </p>
          )}

          {preview.mode === 'replace' && (
            <p className="warn">
              A backup is the whole record, so it replaces what is held now rather than merging into it.
            </p>
          )}

          {preview.plan && preview.plan.conflicts.length > 0 && (
            <div className="conf">
              <p className="cap">
                These disagree. Nothing is written for them; the day keeps what it already holds.
              </p>
              <ul>
                {preview.plan.conflicts.slice(0, 12).map((c) => (
                  <li key={`${c.date}-${c.field}`}>
                    <b>{c.date}</b> {c.field}: holds {c.mine}, the file says {c.theirs}
                  </li>
                ))}
              </ul>
              {preview.plan.conflicts.length > 12 && (
                <p className="cap">and {preview.plan.conflicts.length - 12} more.</p>
              )}
            </div>
          )}

          {preview.skipped.length > 0 && (
            <p className="cap">
              {plural(preview.skipped.length, preview.kind === 'journey' ? 'item was' : 'row was', preview.kind === 'journey' ? 'items were' : 'rows were')} not usable:{' '}
              {preview.skipped.slice(0, 3).map((s) => `${s.what} (${s.reason})`).join(', ')}
              {preview.skipped.length > 3 ? '…' : ''}
            </p>
          )}

          {preview.ekadasiFromCalendar ? (
            <p className="cap">
              The file does not say which days were Ekādaśī, so the calendar does:{' '}
              {plural(preview.ekadasiFromCalendar, 'day comes', 'days come')} in as Ekādaśī.
            </p>
          ) : null}

          {preview.settings && Object.keys(settingsChange(preview.settings, snapshot.config)).length > 0 && (
            <label className="on">
              <input type="checkbox" checked={takeSettings} onChange={(e) => setTakeSettings(e.target.checked)} />
              Use this file's settings: {describeSettings(settingsChange(preview.settings, snapshot.config))}
            </label>
          )}

          {preview.mode === 'merge' && preview.activities && (
            <label className="on">
              <input type="checkbox" checked={takeBoxes} onChange={(e) => setTakeBoxes(e.target.checked)} />
              Take the {preview.activities.length} boxes from the file too, replacing yours
            </label>
          )}

          <div className="row">
            <button type="button" onClick={() => void apply()}>Bring it in</button>
            <button type="button" className="ghost" onClick={() => setPreview(null)}>Leave it</button>
          </div>
        </div>
      )}
    </Block>
  )
}

/* ──────────────────────────────── account ───────────────────────────── */

/**
 * Signing in, and the one question it has to ask.
 *
 * Whatever was recorded on this device before signing in is offered to the
 * account as a merge: days the account lacks are added, gaps are filled, and
 * where the two disagree the account's figure stands. Because nothing in the
 * account can be overwritten, the offer is made whenever the device holds
 * something the account does not — not only while the account is empty,
 * which once let a single entry made after signing in hide a whole history.
 */
function Account() {
  const { session, available, signIn, signOut } = useSession()
  const { backend, config, activities, days, journal, mergeIn, saveNote, refreshNote } = useStore()
  const toast = useToast()
  const [problem, setProblem] = useState('')
  const [offer, setOffer] = useState<CarryPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<Refused[]>([])

  const cloud = backend instanceof SupabaseBackend ? backend : null
  const userId = session.status === 'in' ? session.userId : null

  function leaveHere(plan: CarryPlan) {
    if (userId) declineCarry(userId, plan)
    setOffer(null)
  }

  // Read again whenever the footer changes, which is when a send has finished.
  useEffect(() => {
    let live = true
    void backend.refused?.().then((r) => live && setRefused(r), () => undefined)
    return () => { live = false }
  }, [backend, saveNote])

  useEffect(() => {
    if (!cloud) {
      setOffer(null)
      return
    }
    let live = true
    void (async () => {
      try {
        // The record from before you signed in lives in its own database and
        // is never written over; this is the only thing that reads it.
        const device = await new LocalBackend().load()
        const plan = planCarry({ config, activities, days, journal }, device)
        // "Leave them here" holds until the device has something new to offer.
        const declined = userId !== null && carryDeclined(userId, plan)
        if (live) setOffer(carryIsEmpty(plan) || declined ? null : plan)
      } catch {
        // The device record could not be read. Nothing to offer, and nothing
        // worth saying: the app works either way.
      }
    })()
    return () => { live = false }
    // Worked out once per account, against what it held when the page opened.
  }, [cloud, userId])

  if (!available) return null

  async function begin() {
    setProblem('')
    const failed = await signIn()
    if (failed) setProblem(failed)
  }

  async function carryUp(plan: CarryPlan) {
    setBusy(true)
    try {
      // Pictures live apart from their notes, in the device's own store.
      const device = new LocalBackend()
      const ids = plan.notes.flatMap((n) => (n.photos ?? []).map((p) => p.id))
      const found = await Promise.all(ids.map(async (id) => ({ id, blob: await device.photo(id) })))
      await backend.savePhotos(found.filter((f): f is { id: string; blob: Blob } => f.blob !== null))
      await mergeIn(plan.days, plan.notes)
      setOffer(null)
      toast.show(`Added ${plan.days.length} ${plan.days.length === 1 ? 'day' : 'days'} to your account`)
    } finally {
      setBusy(false)
    }
  }

  async function leave() {
    setProblem('')
    const failed = await signOut()
    if (failed) setProblem(`Not signed out: ${failed}`)
  }

  function keepRefused() {
    const text = JSON.stringify({ anchor: 'changes-not-accepted', refused }, null, 2)
    download(`anchor-not-accepted-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', text)
  }

  async function dropRefused() {
    await backend.forgetRefused?.()
    setRefused([])
    refreshNote()
  }

  if (session.status !== 'in') {
    return (
      <Block
        title="Account"
        note="Anchor works without one. Sign in only to carry the same record between devices."
      >
        <div className="row">
          <button type="button" className="go" onClick={() => void begin()}>Sign in with Google</button>
        </div>
        {problem && <p className="warn" role="alert">{problem}</p>}
      </Block>
    )
  }

  return (
    <Block title="Account" note={backend.describe()}>
      <div className="row">
        <span className="lab">{session.email}</span>
        <button type="button" className="ghost" onClick={() => void leave()}>Sign out</button>
      </div>
      {problem && <p className="warn" role="alert">{problem}</p>}

      {refused.length > 0 && (
        <div className="prev">
          <h4>
            {refused.length} {refused.length === 1 ? 'change was' : 'changes were'} not accepted by your account
          </h4>
          <p className="cap">
            They are still on this device, but the account would not take them, so other devices will
            not see them. Save them to a file before dismissing them.
          </p>
          <ul className="cap">
            {refused.slice(0, 5).map((r, i) => (
              <li key={i}>{refusedLabel(r)}: {r.reason}</li>
            ))}
            {refused.length > 5 && <li>and {refused.length - 5} more</li>}
          </ul>
          <div className="row">
            <button type="button" onClick={keepRefused}>Save to a file</button>
            <button type="button" className="ghost" onClick={() => void dropRefused()}>Dismiss</button>
          </div>
        </div>
      )}

      {offer && (
        <div className="prev">
          <h4>This device holds days your account does not</h4>
          <p className="cap">
            {describeCarry(offer)} Nothing in your account is overwritten: where the two disagree,
            the account keeps its own figure.
          </p>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => void carryUp(offer)}>
              Add them to my account
            </button>
            <button type="button" className="ghost" onClick={() => leaveHere(offer)}>Leave them here</button>
          </div>
        </div>
      )}

      <p className="cap">
        Signing out affects this device only. It leaves the account untouched and puts Anchor back on
        the record kept on this device alone.
      </p>
    </Block>
  )
}

/** What a refused change was about, in a few words. */
function refusedLabel(r: Refused): string {
  const p = r.item
  switch (p.op) {
    case 'day': return `The day ${p.day.date}`
    case 'deleteDay': return `Clearing ${p.date}`
    case 'entry': return `The note “${p.entry.title || p.entry.date}”`
    case 'deleteEntry': return 'Deleting a note'
    case 'config': return 'Settings'
    case 'activities': return 'Your boxes'
    case 'many': return `${plural(p.days.length, 'day')} and ${plural(p.entries.length, 'note')}`
    case 'replaceAll': return 'A restore or import'
    case 'photo': return 'A picture on a note'
    case 'dropPhotos': return 'Removing pictures'
  }
}

/* ──────────────────────────────── take out ──────────────────────────── */

function download(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Revoked on the next tick: the click is synchronous, the fetch is not.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The files, in the order exportFiles gives them: the backup, then the sheets. */
const SHEETS = ['Days', 'Journal', 'Boxes'] as const

function Take({ snapshot }: { snapshot: Snapshot }) {
  // The files are built when a button is pressed, not on every render: with a
  // few hundred days the backup alone is a sizeable string, and Settings
  // re-renders on every keystroke in its fields.
  function save(i: number) {
    const f = exportFiles(snapshot)[i]
    if (f) download(f.name, f.type, f.text)
  }

  return (
    <Block
      title="Take it with you"
      note="The backup is the file to keep: it restores everything, on any device, without duplicating a day."
    >
      <p className="big">{describeExport(snapshot)}</p>
      {snapshot.journal.some((e) => e.photos?.length) && (
        <p className="cap">
          The backup names each note's pictures and files but does not hold them; they are kept on this
          device, and in your account when you are signed in. Keep the originals somewhere too.
        </p>
      )}
      <div className="row">
        <button type="button" onClick={() => save(0)}>
          <Download size={16} aria-hidden="true" /> Backup (JSON)
        </button>
        {SHEETS.map((label, i) => (
          <button key={label} type="button" className="ghost" onClick={() => save(i + 1)}>
            {label} (CSV)
          </button>
        ))}
      </div>
    </Block>
  )
}

/* ─────────────────────────────── danger ─────────────────────────────── */

function Danger({ snapshot, applySnapshot }: {
  snapshot: Snapshot
  applySnapshot: (s: Snapshot) => Promise<void>
}) {
  const toast = useToast()
  const [arming, setArming] = useState<'days' | 'journal' | 'all' | null>(null)

  function wipe(what: 'days' | 'journal' | 'all') {
    const before: Snapshot = {
      config: { ...snapshot.config },
      activities: snapshot.activities.map((a) => ({ ...a })),
      days: { ...snapshot.days },
      journal: [...snapshot.journal],
    }
    const next: Snapshot = {
      ...before,
      days: what === 'journal' ? before.days : {},
      journal: what === 'days' ? before.journal : [],
    }
    void applySnapshot(next)
    setArming(null)
    const gone = what === 'journal' ? 'Notes deleted' : what === 'days' ? 'Days deleted' : 'Everything deleted'
    toast.show(gone, () => { void applySnapshot(before) })
  }

  const dayCount = Object.keys(snapshot.days).length
  const noteCount = snapshot.journal.length
  const labels = {
    days: dayCount === 0 ? 'No days to delete' : dayCount === 1 ? 'Delete the 1 day' : `Delete all ${dayCount} days`,
    journal: noteCount === 0 ? 'No notes to delete' : noteCount === 1 ? 'Delete the 1 note' : `Delete all ${noteCount} notes`,
    all: dayCount + noteCount === 0 ? 'Nothing to delete' : 'Delete everything',
  } as const
  const empty = { days: dayCount === 0, journal: noteCount === 0, all: dayCount + noteCount === 0 }

  return (
    <Block
      title="Danger"
      note="Take a backup first. Undo is offered for a few seconds afterwards, and then it is gone."
    >
      <div className="row">
        {(['days', 'journal', 'all'] as const).map((what) => (
          <button
            key={what}
            type="button"
            className={arming === what ? 'danger on' : 'danger'}
            // Nothing to delete is not a thing to offer, and a confirm step on
            // an empty record would only teach the habit of confirming.
            disabled={empty[what]}
            aria-label={arming === what ? `Confirm: ${labels[what].toLowerCase()}` : labels[what]}
            onClick={() => (arming === what ? wipe(what) : setArming(what))}
            onBlur={() => setArming((a) => (a === what ? null : a))}
          >
            {arming === what ? 'Tap again to confirm' : labels[what]}
          </button>
        ))}
      </div>
    </Block>
  )
}
