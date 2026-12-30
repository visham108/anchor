import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react'
import type { Activity, Config, Day, JournalEntry } from '../lib/types'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, renameDefaults } from '../lib/types'
import { blankDay, orderActivities } from '../lib/day'
import { todayKey } from '../lib/date'
import type { Backend, Snapshot } from '../lib/backends/types'
import { LocalBackend } from '../lib/backends/localBackend'
import { loadCalendar, type VaisnavaCalendar } from '../lib/calendar'
import { safeActivity, safeDay, safeEntry } from '../lib/limits'

interface StoreValue {
  ready: boolean
  config: Config
  activities: Activity[]
  days: Record<string, Day>
  journal: JournalEntry[]
  calendar: VaisnavaCalendar | null
  today: string
  backend: Backend
  saveNote: string

  /** The stored day, or a blank one with the calendar's Ekādaśī applied. */
  dayFor: (date: string) => Day
  updateDay: (date: string, change: (day: Day) => Day) => void
  replaceDay: (day: Day) => void
  setConfig: (change: (c: Config) => Config) => void
  setActivities: (next: Activity[]) => void
  addEntry: (entry: JournalEntry) => void
  updateEntry: (id: string, change: (e: JournalEntry) => JournalEntry) => void
  removeEntry: (id: string) => void
  applySnapshot: (next: Snapshot) => Promise<void>
  /** Adds many days and notes at once; a day given replaces the one held. */
  mergeIn: (days: Day[], notes: JournalEntry[]) => Promise<void>
  /** Reads the save line again, after something outside a write changed it. */
  refreshNote: () => void
  /** Sends every change still waiting out its moment, and resolves once each is kept. */
  settle: () => Promise<void>
  /** Default boxes added to this record on opening it, by name; shown once. */
  addedBoxes: string[]
}

const Ctx = createContext<StoreValue | null>(null)

/**
 * Adds, once, any default box a record made by an older Anchor has never
 * been given — Project work, for records from before it existed. A default
 * already offered and since removed is not brought back.
 */
function withNewDefaults(given: Snapshot): { snap: Snapshot; added: string[] } {
  const renamed = renameDefaults(given.activities)
  const snap = renamed === given.activities ? given : { ...given, activities: renamed }
  const known = new Set(snap.config.knownBoxes ?? [])
  const held = new Set(snap.activities.map((a) => a.id))
  const missing = DEFAULT_ACTIVITIES.filter((d) => !held.has(d.id) && !known.has(d.id))
  const allIds = DEFAULT_ACTIVITIES.map((d) => d.id)
  const upToDate = allIds.every((id) => known.has(id))
  if (!missing.length && upToDate) return { snap, added: [] }
  let next = snap.activities.length ? Math.max(...snap.activities.map((a) => a.position)) : 0
  const activities = [...snap.activities, ...missing.map((d) => ({ ...d, position: (next += 1) }))]
  const config = { ...snap.config, knownBoxes: [...new Set([...known, ...allIds])] }
  return { snap: { ...snap, activities, config }, added: missing.map((d) => d.name) }
}

export function useStore(): StoreValue {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside <Store>')
  return s
}

/** Writes are optimistic: state first, storage a moment later. */
const SAVE_DELAY = 400

export function Store({ children, backend }: { children: ReactNode; backend?: Backend }) {
  const be = useMemo<Backend>(() => backend ?? new LocalBackend(), [backend])
  const [ready, setReady] = useState(false)
  const [config, setConfigState] = useState<Config>(DEFAULT_CONFIG)
  const [activities, setActivitiesState] = useState<Activity[]>(() => DEFAULT_ACTIVITIES.map((a) => ({ ...a })))
  const [days, setDays] = useState<Record<string, Day>>({})
  const [journal, setJournal] = useState<JournalEntry[]>([])
  const [calendar, setCalendar] = useState<VaisnavaCalendar | null>(null)
  const [today, setToday] = useState(() => todayKey())
  const [saveNote, setSaveNote] = useState('Opening…')
  const [addedBoxes, setAddedBoxes] = useState<string[]>([])

  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  /** Read by setConfig, which must not write defaults over a record still loading. */
  const loaded = useRef(false)

  useEffect(() => {
    let live = true
    be.load().then(
      (loadedSnap) => {
        if (!live) return
        const { snap, added } = withNewDefaults(loadedSnap)
        if (added.length || snap.config !== loadedSnap.config || snap.activities !== loadedSnap.activities) {
          // Boxes first, then the settings that say they have been given. A setting
          // changed in between was saved with that in it, and must not be put back.
          void be.saveActivities(snap.activities)
            .then(() => (edited.current.has('config') ? undefined : be.saveConfig(snap.config)))
            .catch(() => undefined)
          setAddedBoxes(added)
        }
        setConfigState(snap.config)
        setActivitiesState(orderActivities(snap.activities))
        setDays(snap.days)
        setJournal(snap.journal)
        loaded.current = true
        setReady(true)
        setSaveNote(be.describe())
      },
      (e: unknown) => {
        if (!live) return
        setReady(true)
        setSaveNote(`Could not open your data: ${(e as Error).message}`)
      },
    )
    return () => {
      live = false
    }
  }, [be])

  // The Ekādaśī table for the chosen place. A load that fails (offline, the
  // first launch after an update) is tried again when the network returns,
  // and every half minute meanwhile, so Ekādaśī does not stay off.
  useEffect(() => {
    let live = true
    let done = false
    let retry = 0
    const attempt = () => {
      if (done || !live) return
      loadCalendar(config.calendarPlace).then(
        (c) => {
          if (!live) return
          done = true
          setCalendar(c)
        },
        () => {
          if (live) retry = window.setTimeout(attempt, 30_000)
        },
      )
    }
    attempt()
    const online = () => {
      window.clearTimeout(retry)
      attempt()
    }
    window.addEventListener('online', online)
    return () => {
      live = false
      window.clearTimeout(retry)
      window.removeEventListener('online', online)
    }
  }, [config.calendarPlace])

  // Roll over at midnight without a reload. A sleeping phone pauses the
  // timer, so the date is also checked the moment the page is seen again:
  // otherwise the first box logged in the morning could land on last night.
  useEffect(() => {
    const check = () => {
      const k = todayKey()
      setToday((prev) => (prev === k ? prev : k))
    }
    const seen = () => { if (document.visibilityState === 'visible') check() }
    const id = setInterval(check, 30_000)
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [])

  /** Writes still waiting out their delay, so a sudden close can flush them. */
  const pending = useRef(new Map<string, () => Promise<void>>())

  /** When each day and note was last edited here, so older news never lands on it. */
  const edited = useRef(new Map<string, number>())

  const later = useCallback((key: string, run: () => Promise<void>) => {
    edited.current.set(key, Date.now())
    const existing = timers.current.get(key)
    if (existing) clearTimeout(existing)
    pending.current.set(key, run)
    timers.current.set(
      key,
      setTimeout(() => {
        timers.current.delete(key)
        pending.current.delete(key)
        run().then(
          () => setSaveNote(be.describe()),
          (e: unknown) => setSaveNote(`Not saved: ${(e as Error).message}`),
        )
      }, SAVE_DELAY),
    )
  }, [be])

  /**
   * A write is held back for a moment so that typing does not hit storage on
   * every keystroke. That moment is also long enough to close a tab in, so
   * the moment the page is hidden every waiting write goes out at once —
   * otherwise the last thing you did is the one thing that is lost.
   */
  const settle = useCallback(async () => {
    const runs = [...pending.current].map(([key, run]) => {
      const timer = timers.current.get(key)
      if (timer) clearTimeout(timer)
      timers.current.delete(key)
      return run()
    })
    pending.current.clear()
    await Promise.allSettled(runs)
  }, [])

  useEffect(() => {
    const flush = () => void settle()
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
    }
  }, [settle])

  // What changed in the account while Anchor was open (on another device, or
  // logged by a connected AI) is read when the page is seen again and once a
  // minute while it is in view. Without it, a phone left open on this morning's
  // copy would send that copy back over the change with its next edit.
  useEffect(() => {
    if (!ready || !be.news) return
    let live = true
    let last = 0
    let busy = false
    const look = async () => {
      if (busy || document.visibilityState !== 'visible' || Date.now() - last < 2_000) return
      busy = true
      const from = last = Date.now()
      const mine = (key: string) => pending.current.has(key) || (edited.current.get(key) ?? 0) >= from
      const news = await be.news!(mine)
      busy = false
      if (!live) return
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
      const { config: set, activities: boxes } = news
      if (set && !mine('config')) {
        // The account hands the fields back in an order of its own.
        const keys = (c: Config) => Object.keys(c) as Array<keyof Config>
        setConfigState((prev) => ([...keys(set), ...keys(prev)].every((k) => same(prev[k], set[k])) ? prev : set))
      }
      if (boxes && !mine('activities')) setActivitiesState((prev) => (same(prev, boxes) ? prev : boxes))
      if (news.gone.length) {
        const gone = new Set(news.gone.filter((id) => !mine(`entry:${id}`)))
        setJournal((prev) => (prev.some((e) => gone.has(e.id)) ? prev.filter((e) => !gone.has(e.id)) : prev))
      }
      if (news.days.length) {
        setDays((prev) => {
          const fresh = news.days.filter((d) => !mine(`day:${d.date}`) && !same(prev[d.date], d))
          return fresh.length ? { ...prev, ...Object.fromEntries(fresh.map((d) => [d.date, d])) } : prev
        })
      }
      if (news.entries.length) {
        setJournal((prev) => {
          const byId = new Map(prev.map((e) => [e.id, e]))
          const fresh = news.entries.filter((e) => !mine(`entry:${e.id}`) && !same(byId.get(e.id), e))
          if (!fresh.length) return prev
          const ids = new Set(fresh.map((e) => e.id))
          return [...fresh, ...prev.filter((e) => !ids.has(e.id))]
        })
      }
    }
    const go = () => void look()
    // Asked for by a button here that changes the account directly.
    const now = () => { last = 0; void look() }
    const id = setInterval(go, 60_000)
    document.addEventListener('visibilitychange', go)
    window.addEventListener('focus', go)
    window.addEventListener('online', go)
    window.addEventListener('anchor:look', now)
    return () => {
      live = false
      clearInterval(id)
      window.removeEventListener('anchor:look', now)
      document.removeEventListener('visibilitychange', go)
      window.removeEventListener('focus', go)
      window.removeEventListener('online', go)
    }
  }, [be, ready])

  const dayFor = useCallback(
    (date: string): Day => {
      const held = days[date]
      if (held) return held
      const fresh = blankDay(date)
      // A date never touched takes its Ekādaśī from the calendar.
      if (config.autoEkadasi && calendar?.isEkadasi(date)) fresh.type = 'ek'
      return fresh
    },
    [days, calendar, config.autoEkadasi],
  )

  const replaceDay = useCallback(
    (raw: Day) => {
      const day = safeDay(raw)
      setDays((prev) => ({ ...prev, [day.date]: day }))
      later(`day:${day.date}`, () => be.saveDay(day))
    },
    [be, later],
  )

  const updateDay = useCallback(
    (date: string, change: (day: Day) => Day) => {
      setDays((prev) => {
        const base = prev[date] ?? (() => {
          const d = blankDay(date)
          if (config.autoEkadasi && calendar?.isEkadasi(date)) d.type = 'ek'
          return d
        })()
        const next = safeDay(change(base))
        later(`day:${date}`, () => be.saveDay(next))
        return { ...prev, [date]: next }
      })
    },
    [be, later, calendar, config.autoEkadasi],
  )

  const setConfig = useCallback(
    (change: (c: Config) => Config) => {
      // Before the record has loaded, the settings on screen are the
      // defaults; saving a change to them would write those over the real ones.
      if (!loaded.current) return
      edited.current.set('config', Date.now())
      setConfigState((prev) => {
        const next = change(prev)
        // Settings are chosen, not typed, so there is no storm to hold back:
        // the write goes out at once and cannot be lost by closing the tab.
        void be.saveConfig(next).then(
          () => setSaveNote(be.describe()),
          (e: unknown) => setSaveNote(`Not saved: ${(e as Error).message}`),
        )
        return next
      })
    },
    [be],
  )

  const setActivities = useCallback(
    (next: Activity[]) => {
      const ordered = orderActivities(next.map(safeActivity))
      setActivitiesState(ordered)
      later('activities', () => be.saveActivities(ordered))
    },
    [be, later],
  )

  const addEntry = useCallback(
    (raw: JournalEntry) => {
      const entry = safeEntry(raw)
      setJournal((prev) => [entry, ...prev])
      later(`entry:${entry.id}`, () => be.saveEntry(entry))
    },
    [be, later],
  )

  const updateEntry = useCallback(
    (id: string, change: (e: JournalEntry) => JournalEntry) => {
      setJournal((prev) => {
        const next = prev.map((e) => (e.id === id ? safeEntry(change(e)) : e))
        const changed = next.find((e) => e.id === id)
        if (changed) later(`entry:${id}`, () => be.saveEntry(changed))
        return next
      })
    },
    [be, later],
  )

  const removeEntry = useCallback(
    (id: string) => {
      setJournal((prev) => prev.filter((e) => e.id !== id))
      later(`entry:${id}`, () => be.deleteEntry(id))
    },
    [be, later],
  )

  const applySnapshot = useCallback(
    async (given: Snapshot) => {
      const next: Snapshot = {
        ...given,
        activities: given.activities.map(safeActivity),
        days: Object.fromEntries(Object.entries(given.days).map(([k, d]) => [k, safeDay(d)])),
        journal: given.journal.map(safeEntry),
      }
      setConfigState(next.config)
      setActivitiesState(orderActivities(next.activities))
      setDays(next.days)
      setJournal(next.journal)
      await be.replaceAll(next)
      setSaveNote(be.describe())
    },
    [be],
  )

  const mergeIn = useCallback(
    async (givenDays: Day[], givenNotes: JournalEntry[]) => {
      const more = givenDays.map(safeDay)
      const notes = givenNotes.map(safeEntry)
      for (const d of more) edited.current.set(`day:${d.date}`, Date.now())
      for (const e of notes) edited.current.set(`entry:${e.id}`, Date.now())
      setDays((prev) => {
        const next = { ...prev }
        for (const d of more) next[d.date] = d
        return next
      })
      setJournal((prev) => {
        const ids = new Set(notes.map((e) => e.id))
        return [...notes, ...prev.filter((e) => !ids.has(e.id))]
      })
      await be.saveMany(more, notes)
      setSaveNote(be.describe())
    },
    [be],
  )

  const refreshNote = useCallback(() => setSaveNote(be.describe()), [be])

  const value = useMemo<StoreValue>(
    () => ({
      ready, config, activities, days, journal, calendar, today, backend: be, saveNote,
      dayFor, updateDay, replaceDay, setConfig, setActivities,
      addEntry, updateEntry, removeEntry, applySnapshot, mergeIn, refreshNote, settle, addedBoxes,
    }),
    [
      ready, config, activities, days, journal, calendar, today, be, saveNote,
      dayFor, updateDay, replaceDay, setConfig, setActivities,
      addEntry, updateEntry, removeEntry, applySnapshot, mergeIn, refreshNote, settle, addedBoxes,
    ],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
