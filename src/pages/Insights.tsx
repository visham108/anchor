import { useEffect, useMemo, useState } from 'react'
import { Seg } from '../components/ui'
import { PRESETS, resolveRange, type RangePreset } from '../lib/insights/range'
import { useStore } from '../state/store'
import { BoxesLens } from './insights/BoxesLens'
import { SadhanaLens } from './insights/SadhanaLens'
import { JournalLens } from './insights/JournalLens'
import { TogetherLens } from './insights/TogetherLens'

type Lens = 'boxes' | 'sadhana' | 'journal' | 'together'

const LENSES: Array<{ value: Lens; label: string }> = [
  { value: 'boxes', label: 'Boxes' },
  { value: 'sadhana', label: 'Sādhana' },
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
  const { today, days: stored, journal } = useStore()
  const [state, setState] = useState<Remembered>(remembered)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* nothing to do if the browser will not keep it */
    }
  }, [state])

  const range = useMemo(
    () => resolveRange(state.preset, today, { from: state.from, to: state.to }),
    [state.preset, state.from, state.to, today],
  )

  // A journal-only record is still a record: the Journal lens has plenty to
  // show before a single box has been filled in.
  const anything = Object.keys(stored).length > 0 || journal.length > 0

  return (
    <>
      <header className="band sky">
        <div className="wrap">
          <div className="head">
            <div>
              <h1>Insights</h1>
              <p>What the record shows over {range.label}.</p>
            </div>
          </div>

          <div className="hist-ctrl">
            <Seg
              label="Range"
              className=""
              value={state.preset}
              options={PRESETS}
              onChange={(preset) => setState((s) => ({ ...s, preset }))}
            />
            {state.preset === 'custom' && (
              <div className="dates">
                <label>
                  From{' '}
                  <input
                    type="date"
                    aria-label="Range start"
                    max={state.to ?? today}
                    value={state.from ?? range.from}
                    onChange={(e) => setState((s) => ({ ...s, from: e.target.value }))}
                  />
                </label>
                <label>
                  to{' '}
                  <input
                    type="date"
                    aria-label="Range end"
                    min={state.from ?? undefined}
                    max={today}
                    value={state.to ?? range.to}
                    onChange={(e) => setState((s) => ({ ...s, to: e.target.value }))}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="hist-ctrl" style={{ marginBottom: 0 }}>
            <Seg
              label="Lens"
              className=""
              value={state.lens}
              options={LENSES}
              onChange={(lens) => setState((s) => ({ ...s, lens }))}
            />
            <span className="lab">
              {state.lens === 'boxes' && 'Time given, no scores. Today is shown but never counted.'}
              {state.lens === 'sadhana' && 'An unlogged past day counts as zero, as it always did.'}
              {state.lens === 'journal' && 'What was written, and what it was about.'}
              {state.lens === 'together' && 'Associations across the three, never causes.'}
            </span>
          </div>
        </div>
      </header>

      <section className="band">
        <div className="wrap">
          {!anything ? (
            <p className="empty">
              Nothing recorded yet. Fill in a day on Today, or bring your history across in Settings.
            </p>
          ) : (
            <div className="ins">
              {state.lens === 'boxes' && <BoxesLens range={range} />}
              {state.lens === 'sadhana' && <SadhanaLens range={range} />}
              {state.lens === 'journal' && <JournalLens range={range} />}
              {state.lens === 'together' && <TogetherLens range={range} />}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
