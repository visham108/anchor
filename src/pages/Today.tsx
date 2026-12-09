import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Ring } from '../components/Ring'
import { MorningProgramCard, SadhanaQuick, ScoreCard } from '../components/sadhana'
import { NumberField, Seg } from '../components/ui'
import { addDays, formatDay, formatDayLong, hm, isDayKey } from '../lib/date'
import {
  extra, isOffDay, logged, met, mins, openMinutes, target, withMinutes, withProgram,
} from '../lib/day'
import { spiritualMinutes } from '../lib/sadhana/immersion'
import { scoreDay } from '../lib/sadhana/scoring'
import { newEntry } from '../lib/journal'
import { useStore } from '../state/store'
import { useToast } from '../state/toasts'
import type { Day } from '../lib/types'

const MAX_MINUTES = 900

function paranaLabel(parana: { from: string; to: string }): string {
  const [d0, t0] = parana.from.split('T')
  const [d1, t1] = parana.to.split('T')
  const day0 = formatDay(d0, { year: undefined })
  if (d0 === d1) return `pāraṇa ${day0}, ${t0}–${t1}`
  return `pāraṇa ${day0} ${t0} – ${formatDay(d1, { year: undefined })} ${t1}`
}

export function Today() {
  const { date: param } = useParams()
  const navigate = useNavigate()
  const { activities, config, calendar, today, dayFor, updateDay } = useStore()
  const toast = useToast()

  const date = isDayKey(param) ? param : today
  const isToday = date === today
  const day = dayFor(date)

  const boxes = useMemo(() => activities.filter((a) => a.enabled), [activities])
  const minutesOf = useCallback(
    (id: string) => Math.round((day.log[id] ?? 0) / 60),
    [day.log],
  )

  const change = useCallback(
    (fn: (d: Day) => Day) => updateDay(date, fn),
    [updateDay, date],
  )

  const score = useMemo(() => scoreDay(day, config, minutesOf), [day, config, minutesOf])
  const open = openMinutes(boxes, day, config)
  const engaged = logged(boxes, day)
  const beyond = extra(boxes, day, config)
  const unmet = boxes.filter((a) => target(a, day, config) > 0 && !met(a, day, config))
  const ek = calendar?.get(date) ?? null

  const listRef = useRef<HTMLUListElement>(null)
  const focusBox = useCallback((id: string) => {
    const el = listRef.current?.querySelector<HTMLInputElement>(`#box-${id}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.focus()
  }, [])

  const nextBox = useCallback((index: number) => {
    const inputs = listRef.current?.querySelectorAll<HTMLInputElement>('input[type=number]')
    inputs?.[index + 1]?.focus()
  }, [])

  const line = isToday
    ? open > 0
      ? `${hm(open)} still open today`
      : 'Every minimum met today'
    : open > 0
      ? `${hm(open)} short of the minimums`
      : 'Every minimum met'

  return (
    <>
      <header className="band sky">
        <div className="wrap">
          <div className="head">
            <div>
              <h1>Anchor</h1>
              <p>
                {formatDayLong(date)}
                {!isToday && ` ${date.slice(0, 4)}`} · {line}
                {ek && (
                  <>
                    {' · '}
                    <span className="ek">
                      {ek.mahadvadasi ? 'Mahādvādaśī' : 'Ekādaśī'}
                      {ek.parana ? ` · ${paranaLabel(ek.parana)}` : ''}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="hero">
            <div className="card gl">
              <Ring activities={boxes} day={day} config={config} onPick={focusBox} />
            </div>

            <div className="card gl now">
              <div className="dateRow">
                <div className="step">
                  <button
                    type="button"
                    aria-label="Previous day"
                    onClick={() => navigate(`/day/${addDays(date, -1)}`)}
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <input
                    type="date"
                    aria-label="Date"
                    value={date}
                    max={today}
                    onChange={(e) => {
                      if (isDayKey(e.target.value)) navigate(`/day/${e.target.value}`)
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Next day"
                    disabled={date >= today}
                    onClick={() => navigate(`/day/${addDays(date, 1)}`)}
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </div>
                {!isToday && (
                  <button type="button" className="ghost" onClick={() => navigate('/')}>
                    Today
                  </button>
                )}
              </div>

              <div className="modes">
                <span className="ml">Day</span>
                <Seg
                  label="Day type"
                  value={day.type}
                  options={[
                    { value: 'reg', label: 'Regular' },
                    { value: 'ek', label: 'Ekādaśī' },
                  ]}
                  onChange={(v) => change((d) => ({ ...d, type: v }))}
                />

                <span className="ml">Work</span>
                <Seg
                  label="Work or non-work day"
                  value={isOffDay(day, config) ? 'off' : 'on'}
                  options={[
                    { value: 'on', label: 'Work day' },
                    { value: 'off', label: 'Non-work' },
                  ]}
                  onChange={(v) => change((d) => ({ ...d, off: v === 'off' }))}
                />

                <span className="ml">Gym</span>
                <Seg
                  label="Gym"
                  value={day.gymOff ? 'rest' : 'on'}
                  options={[
                    { value: 'on', label: 'Training' },
                    { value: 'rest', label: 'Resting' },
                  ]}
                  onChange={(v) => change((d) => ({ ...d, gymOff: v === 'rest' }))}
                />
              </div>

              <div className="duo">
                <div>
                  <span className="lab">Total engaged</span>
                  <div className="clock">{hm(engaged)}</div>
                </div>
                <div>
                  <span className="lab">{isToday ? 'Still open' : 'Left open'}</span>
                  <div className="clock">{hm(open)}</div>
                </div>
              </div>

              {beyond > 0 && <p className="over" style={{ margin: 0 }}>{hm(beyond)} beyond the minimums</p>}

              <div className="chips">
                {unmet.length === 0 ? (
                  <span className="empty">Every minimum met. Nothing is asking for you.</span>
                ) : (
                  unmet.map((a) => (
                    <button key={a.id} type="button" className="chip" onClick={() => focusBox(a.id)}>
                      {a.name}
                      <b>{hm(target(a, day, config) - mins(a, day))}</b>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          <SadhanaQuick
            day={day}
            config={config}
            onChange={change}
            spiritual={spiritualMinutes(boxes, minutesOf)}
            arati={minutesOf('arati')}
          />
        </div>
      </header>

      <section className="band">
        <div className="wrap">
          <div className="lhead" style={{ marginBottom: 18 }}>
            <h2>Sādhana</h2>
            <span className="lab">Scores live here, and nowhere else</span>
          </div>
          <div className="strip2">
            <MorningProgramCard
              program={day.morningProgram}
              onChange={(next) => change((d) => withProgram(d, next, config))}
              blooped={day.blooped}
              bloopNote={day.bloopNote}
              onBloop={(blooped, note) => change((d) => ({ ...d, blooped, bloopNote: note }))}
            />
            <ScoreCard score={score} />
          </div>
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <div className="lhead" style={{ marginBottom: 10 }}>
            <h2>Daily time boxes</h2>
            <span className="lab">
              {hm(engaged)} engaged · {hm(open)} open
            </span>
          </div>
          <ul className="list" ref={listRef}>
            {boxes.map((a, i) => {
              const t = target(a, day, config)
              const m = mins(a, day)
              const over = Math.max(0, m - t)
              const span = Math.max(t, m) || 1
              const done = Math.min(m, t)
              const resting = t === 0
              return (
                <li key={a.id} className={resting ? 'off' : undefined}>
                  <div className="t">{hm(m)}</div>
                  <div className="nmc">
                    <b>{a.name}</b>
                    <span>
                      {a.id === 'japa' && day.japaRounds != null
                        ? `${day.japaRounds} ${day.japaRounds === 1 ? 'round' : 'rounds'} chanted`
                        : a.description}
                    </span>
                  </div>
                  <div className="pr">
                    <div className="bar">
                      {done > 0 && (
                        <i
                          className={over > 0 ? 'b1' : 'b1 whole'}
                          style={{ width: `${(done / span) * 100}%`, background: `var(--${a.category})` }}
                        />
                      )}
                      {over > 0 && <i className="b2" style={{ width: `${(over / span) * 100}%` }} />}
                    </div>
                    <div className="stat">
                      {resting
                        ? 'Resting today'
                        : m >= t
                          ? over > 0
                            ? `Minimum met · ${hm(over)} beyond`
                            : 'Minimum met'
                          : `${hm(t - m)} to go of ${hm(t)}`}
                    </div>
                  </div>
                  <div className="ent">
                    <NumberField
                      id={`box-${a.id}`}
                      label={`${a.name} minutes`}
                      value={m}
                      max={MAX_MINUTES}
                      onChange={(n) => change((d) => withMinutes(d, a.id, n))}
                      onEnter={() => nextBox(i)}
                    />
                    min
                  </div>
                  <div className="btns">
                    <button
                      type="button"
                      className="act ghost"
                      disabled={resting || m >= t}
                      onClick={() => change((d) => withMinutes(d, a.id, t))}
                    >
                      Full
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={m === 0}
                      onClick={() => {
                        const before = m
                        change((d) => withMinutes(d, a.id, 0))
                        toast.show(`${a.name} cleared`, () => change((d) => withMinutes(d, a.id, before)))
                      }}
                    >
                      Clear
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </section>

      <NoteBand date={date} />
    </>
  )
}

/** Quick capture: one field, inline #tags, Enter saves. */
function NoteBand({ date }: { date: string }) {
  const { journal, addEntry, removeEntry } = useStore()
  const toast = useToast()
  const [text, setText] = useState('')

  const mine = journal
    .filter((e) => e.date === date)
    .sort((a, b) => b.at.localeCompare(a.at))

  function save() {
    const body = text.trim()
    if (!body) return
    const entry = newEntry(new Date(), body, { date })
    addEntry(entry)
    setText('')
    toast.show('Note saved', () => removeEntry(entry.id))
  }

  return (
    <section className="band">
      <div className="wrap">
        <div className="lhead" style={{ marginBottom: 14 }}>
          <h2>{mine.length ? 'Notes today' : 'A note for today'}</h2>
          <span className="lab">{mine.length ? `${mine.length} so far` : 'Whatever is worth keeping'}</span>
        </div>
        <div className="card gl compose">
          <textarea
            id="note"
            aria-label="Today’s note"
            value={text}
            placeholder="What happened, what you heard, what you want to remember. #tags work inline."
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                save()
              }
            }}
          />
          <div className="foot">
            <span className="hint">Enter saves · Shift ⏎ for a new line · #tag to file it</span>
            <button type="button" className="go" disabled={!text.trim()} onClick={save}>
              Save note
            </button>
          </div>
        </div>

        {mine.length > 0 && (
          <div className="timeline" style={{ marginTop: 20 }}>
            <div className="jday">
              <div className="when">
                {formatDay(date, { year: undefined })}
                <span>{mine.length} {mine.length === 1 ? 'note' : 'notes'}</span>
              </div>
              <div className="jentries">
                {mine.map((e) => (
                  <article key={e.id} className={e.pinned ? 'jcard pin' : 'jcard'}>
                    <div className="meta">
                      <time dateTime={e.at}>
                        {new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                      </time>
                      {e.tags.length > 0 && <span>{e.tags.map((t) => `#${t}`).join(' ')}</span>}
                    </div>
                    <div className="jbody">{e.body}</div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
