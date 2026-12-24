import { useEffect, useMemo, useState } from 'react'
import { DateField, Seg } from '../components/ui'
import { PRESETS, resolveRange, type RangePreset } from '../lib/insights/range'
import { useStore } from '../state/store'
import { SadhanaLens } from './insights/SadhanaLens'
import { JournalLens } from './insights/JournalLens'
import { usePageTitle } from '../lib/title'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { DayLens } from './insights/DayLens'
import { CatchUpLens } from './insights/CatchUpLens'
import { GymLens } from './insights/GymLens'

type Lens = 'sadhana' | 'day' | 'catchup' | 'gym' | 'journal'

const LENSES: Array<{ value: Lens; label: string }> = [
  { value: 'sadhana', label: 'Sādhana' },
  { value: 'day', label: 'Day' },
  { value: 'catchup', label: 'Catch up' },
  { value: 'gym', label: 'Gym' },
  { value: 'journal', label: 'Journal' },
]

const KEY = 'anchor.insights'

interface Remembered {
  preset: RangePreset
  lens: Lens
  from?: string
  to?: string
}

function remembered(): Remembered {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const kept = { preset: '30', lens: 'day', ...(JSON.parse(raw) as Partial<Remembered>) } as Remembered
      // Routine, Balance and Together were folded into Day; a remembered one opens it.
      if (!LENSES.some((l) => l.value === kept.lens)) kept.lens = 'day'
      return kept
    }
  } catch {
    /* a corrupt or blocked store is not worth an error */
  }
  return { preset: '30', lens: 'day' }
}

export function Insights() {
  usePageTitle('Insights')
  const { today, days: stored, journal } = useStore()
  // Home and Today link straight to a lens over their own window (#/insights?lens=day&over=30).
  const [params] = useSearchParams()
  const [state, setState] = useState<Remembered>(() => {
    const kept = remembered()
    const lens = params.get('lens')
    const over = params.get('over')
    if (LENSES.some((l) => l.value === lens)) kept.lens = lens as Lens
    if (PRESETS.some((p) => p.value === over)) {
      return { ...kept, preset: over as RangePreset, from: params.get('from') ?? undefined, to: params.get('to') ?? undefined }
    }
    return kept
  })

  // A link from one lens to another lands here with the page already open.
  const { key: visit } = useLocation()
  useEffect(() => {
    const lens = params.get('lens')
    if (LENSES.some((l) => l.value === lens)) setState((s) => (s.lens === lens ? s : { ...s, lens: lens as Lens }))
    // Only a new visit chooses the lens; the tabs change it without one.
  }, [visit, params])

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* nothing to do if the browser will not keep it */
    }
  }, [state])

  // The first day anything was kept, so "All time" starts where the record does.
  const earliest = useMemo(() => {
    let first: string | undefined
    for (const k of Object.keys(stored)) if (!first || k < first) first = k
    for (const e of journal) if (!first || e.date < first) first = e.date
    return first
  }, [stored, journal])

  const range = useMemo(
    () => resolveRange(state.preset, today, { from: state.from, to: state.to }, earliest),
    [state.preset, state.from, state.to, today, earliest],
  )

  // Put the dates the custom fields are showing into state, so that what is
  // on screen is what is stored.
  //
  // They used to only be shown: the fields fell back to the resolved range
  // when state held nothing, which looks identical and is not. Accepting the
  // start the field already offered set nothing, so changing the end
  // recomputed the start from scratch and it jumped to a date nobody had
  // chosen — thirty days before the new end. It went unseen for as long as it
  // did because the default start and the one being typed are usually
  // different dates; on the one day a year they coincide, the test noticed.
  useEffect(() => {
    if (state.preset !== 'custom') return
    if (state.from && state.to) return
    setState((s) => ({ ...s, from: s.from ?? range.from, to: s.to ?? range.to }))
  }, [state.preset, state.from, state.to, range.from, range.to])

  // A journal-only record is still a record: the Journal lens has plenty to
  // show before a single box has been filled in.
  const anything = Object.keys(stored).length > 0 || journal.length > 0

  return (
    <div className="page insights">
      <header className="pageHead">
        <h1>Insights</h1>
        <p className="sub">What the record shows over {range.label}.</p>
      </header>

      {/* One bar that stays at the top while the page moves: which lens, and over how long. */}
      <div className="controls">
        <Seg
          label="Lens"
          look="tabs"
          value={state.lens}
          options={LENSES}
          onChange={(lens) => setState((s) => ({ ...s, lens }))}
        />
        <div className="rangeRow">
          <Seg
            label="Range"
            value={state.preset}
            options={PRESETS}
            onChange={(preset) => setState((s) => ({ ...s, preset }))}
          />
        </div>
      </div>
      <div className="underBar">
        {state.preset === 'custom' && (
          <div className="dates">
            {/*
              Neither field bounds the other. They used to: the start's
              `max` was the end and the end's `min` was the start, which
              reads as careful and behaves badly — a half-typed end year
              put the start out of its own range and the browser cleared
              the date the person had already chosen. The only bound that
              is always true is that neither can be in the future; a start
              later than the end is read as the pair in the other order.
            */}
            <span className="between">
              From
              <DateField
                label="Range start"
                max={today}
                value={state.from ?? range.from}
                onChange={(v) => setState((s) => ({ ...s, from: v }))}
              />
              to
              <DateField
                label="Range end"
                max={today}
                value={state.to ?? range.to}
                onChange={(v) => setState((s) => ({ ...s, to: v }))}
              />
            </span>
          </div>
        )}
        <p className="lensNote">
          {state.lens === 'day' && 'The whole day: sādhana beside the routine of work, family, body and projects, in time given. Today is shown but never counted.'}
          {state.lens === 'sadhana' && 'An unlogged past day counts as zero, as it always did.'}
          {state.lens === 'catchup' && 'What was asked, what was done, and a feasible way to make up the difference.'}
          {state.lens === 'gym' && 'How steady the gym is: every day not marked a rest day is a planned day.'}
          {state.lens === 'journal' && 'What was written, and what it was about.'}
        </p>
      </div>

      {!anything ? (
        <p className="empty">
          Nothing recorded yet. <Link to="/today">Fill in today</Link>, or{' '}
          <Link to="/settings?go=import">bring your history across</Link>.
        </p>
      ) : (
        <div className="ins">
          {/* The lens names its section, so chart titles sit under an h2, not straight under the h1. */}
          <h2 className="sr">{LENSES.find((l) => l.value === state.lens)?.label}</h2>
          {state.lens === 'sadhana' && <SadhanaLens range={range} />}
          {state.lens === 'day' && <DayLens range={range} />}
          {state.lens === 'catchup' && <CatchUpLens range={range} />}
          {state.lens === 'gym' && <GymLens range={range} />}
          {state.lens === 'journal' && <JournalLens range={range} />}
        </div>
      )}
    </div>
  )
}
