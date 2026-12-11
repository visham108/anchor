import { useEffect, useMemo, useState } from 'react'
import { Seg } from '../components/ui'
import { PRESETS, resolveRange, type RangePreset } from '../lib/insights/range'
import { useStore } from '../state/store'
import { RoutineLens } from './insights/RoutineLens'
import { SadhanaLens } from './insights/SadhanaLens'
import { JournalLens } from './insights/JournalLens'
import { usePageTitle } from '../lib/title'
import { Link } from 'react-router-dom'
import { TogetherLens } from './insights/TogetherLens'
import { BalanceLens } from './insights/BalanceLens'

// 'boxes' is kept as the stored value so a remembered choice still opens the
// same lens; only its name changed, to what it is: the daily routine.
type Lens = 'boxes' | 'sadhana' | 'balance' | 'journal' | 'together'

const LENSES: Array<{ value: Lens; label: string }> = [
  { value: 'sadhana', label: 'Sādhana' },
  { value: 'boxes', label: 'Routine' },
  { value: 'balance', label: 'Balance' },
  { value: 'journal', label: 'Journal' },
  { value: 'together', label: 'Together' },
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
    if (raw) return { preset: '30', lens: 'boxes', ...(JSON.parse(raw) as Partial<Remembered>) }
  } catch {
    /* a corrupt or blocked store is not worth an error */
  }
  return { preset: '30', lens: 'boxes' }
}

export function Insights() {
  usePageTitle('Insights')
  const { today, days: stored, journal } = useStore()
  const [state, setState] = useState<Remembered>(remembered)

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
                <label>
                  From{' '}
                  <input
                    type="date"
                    aria-label="Range start"
                    max={today}
                    value={state.from ?? range.from}
                    onChange={(e) => setState((s) => ({ ...s, from: e.target.value }))}
                  />
                </label>
                <label>
                  to{' '}
                  <input
                    type="date"
                    aria-label="Range end"
                    max={today}
                    value={state.to ?? range.to}
                    onChange={(e) => setState((s) => ({ ...s, to: e.target.value }))}
                  />
                </label>
              </div>
            )}
          </div>
          <p className="lensNote">
            {state.lens === 'boxes' && 'The routine outside sādhana — work, family, body, projects — in time given. Today is shown but never counted.'}
            {state.lens === 'balance' && 'Sādhana and the routine side by side, in time given. Today is shown but never counted.'}
            {state.lens === 'sadhana' && 'An unlogged past day counts as zero, as it always did.'}
            {state.lens === 'journal' && 'What was written, and what it was about.'}
            {state.lens === 'together' && 'Associations across the three, never causes.'}
          </p>
        </div>
      </header>

      {!anything ? (
        <p className="empty">
          Nothing recorded yet. <Link to="/">Fill in today</Link>, or{' '}
          <Link to="/settings?go=import">bring your history across</Link>.
        </p>
      ) : (
        <div className="ins">
          {/* The lens names its section, so chart titles sit under an h2, not straight under the h1. */}
          <h2 className="sr">{LENSES.find((l) => l.value === state.lens)?.label}</h2>
          {state.lens === 'boxes' && <RoutineLens range={range} />}
          {state.lens === 'sadhana' && <SadhanaLens range={range} />}
          {state.lens === 'balance' && <BalanceLens range={range} />}
          {state.lens === 'journal' && <JournalLens range={range} />}
          {state.lens === 'together' && <TogetherLens range={range} />}
        </div>
      )}
    </div>
  )
}
