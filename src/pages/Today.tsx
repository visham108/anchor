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
import { CATEGORIES, type CategoryKey } from '../lib/types'
import type { Activity, Config, Day } from '../lib/types'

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

  const listRef = useRef<HTMLDivElement>(null)
  const focusBox = useCallback((id: string) => {
    const el = listRef.current?.querySelector<HTMLInputElement>(`#box-${id}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.focus()
  }, [])

  /* Enter moves to the next box down the page. The rows are grouped now, so
     "next" is the next entry field in document order, not the next index of a
     flat array — which would skip across a category heading or stop short. */
  const nextBox = useCallback((id: string) => {
    const inputs = [...(listRef.current?.querySelectorAll<HTMLInputElement>('input[type=number]') ?? [])]
    const here = inputs.findIndex((el) => el.id === `box-${id}`)
    if (here >= 0) inputs[here + 1]?.focus()
  }, [])

  /* The boxes, kept in their own order but gathered under their category, so
     thirteen rows read as five groups. Order follows CATEGORIES, and within a
     group the box's own position, which is what the Settings editor sets. */
  const groups = useMemo(() => {
    const keys = Object.keys(CATEGORIES) as CategoryKey[]
    return keys
      .map((key) => {
        const items = boxes.filter((a) => a.category === key)
        const want = items.reduce((n, a) => n + target(a, day, config), 0)
        const got = items.reduce((n, a) => n + Math.min(mins(a, day), target(a, day, config)), 0)
        const asked = items.filter((a) => target(a, day, config) > 0)
        return { key, name: CATEGORIES[key], items, want, got, asked: asked.length,
                 done: asked.filter((a) => met(a, day, config)).length }
      })
      .filter((g) => g.items.length > 0)
  }, [boxes, day, config])

  const wanted = groups.reduce((n, g) => n + g.want, 0)

  /* Not every unmet box, which at the start of a day is every box there is —
     the five asking for the most. The whole list is a scroll away. */
  const asking = useMemo(
    () => [...unmet]
      .sort((a, b) => (target(b, day, config) - mins(b, day)) - (target(a, day, config) - mins(a, day)))
      .slice(0, 5),
    [unmet, day, config],
  )

  const line = isToday
    ? open > 0
      ? 'still open today'
      : 'Every minimum met today'
    : open > 0
      ? 'short of the minimums'
      : 'Every minimum met'

  return (
    <>
      <header className="band sky">
        <div className="wrap">
          <div className="masthead">
            <div>
              {ek && (
                <p className="mark">
                  {ek.mahadvadasi ? 'Mahādvādaśī' : 'Ekādaśī'}
                  {ek.parana ? ` · ${paranaLabel(ek.parana)}` : ''}
                </p>
              )}
              <h1>
                {formatDayLong(date)}
                {!isToday && ` ${date.slice(0, 4)}`}
              </h1>
            </div>

            <div className="daynav">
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
              {!isToday && (
                <button type="button" className="ghost" onClick={() => navigate('/')}>
                  Today
                </button>
              )}
            </div>
          </div>

          <div className="hero">
            <div className="state">
              <p className="statement">
                {open > 0 ? <b>{hm(open)}</b> : null}
                <span>{line}</span>
              </p>

              {/* The day as one band: each category takes the width it asks
                  for, and fills with its own colour as the time goes in. */}
              <div
                className="meter"
                role="img"
                aria-label={`${hm(engaged)} engaged of ${hm(wanted)} asked for`}
              >
                {groups.filter((g) => g.want > 0).map((g) => (
                  <span key={g.key} className="mseg" style={{ flexGrow: g.want }}>
                    <i style={{ width: `${(g.got / g.want) * 100}%`, background: `var(--${g.key})` }} />
                  </span>
                ))}
              </div>

              <p className="under">
                {boxes.filter((a) => target(a, day, config) > 0 && met(a, day, config)).length} of{' '}
                {boxes.filter((a) => target(a, day, config) > 0).length} minimums met
                {' · '}{hm(engaged)} engaged
                {beyond > 0 && <> · <span className="over">{hm(beyond)} beyond</span></>}
              </p>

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

              <div className="chips">
                {asking.length === 0 ? (
                  <span className="empty">Every minimum met. Nothing is asking for you.</span>
                ) : (
                  asking.map((a) => (
                    <button key={a.id} type="button" className="chip" onClick={() => focusBox(a.id)}>
                      {a.name}
                      <b>{hm(target(a, day, config) - mins(a, day))}</b>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="fig-slot">
              <Ring activities={boxes} day={day} config={config} onPick={focusBox} />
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

          <div className="groups" ref={listRef}>
            {groups.map((g) => (
              <section key={g.key} className="cgroup" aria-labelledby={`cat-${g.key}`}>
                <div className="chead">
                  <h3 id={`cat-${g.key}`}>
                    <i className="cdot" style={{ background: `var(--${g.key})` }} aria-hidden="true" />
                    {g.name}
                  </h3>
                  <span className="lab">
                    {g.asked === 0
                      ? 'Resting today'
                      : `${g.done} of ${g.asked} met · ${hm(g.got)} of ${hm(g.want)}`}
                  </span>
                </div>

                <ul className="list">
                  {g.items.map((a) => (
                    <BoxRow
                      key={a.id}
                      a={a}
                      day={day}
                      config={config}
                      onChange={change}
                      onEnter={() => nextBox(a.id)}
                      toast={toast}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </section>

      <NoteBand date={date} />
    </>
  )
}

/**
 * One box. The entry field is the way in — type the minutes — and the two
 * buttons beside it are shortcuts, not the main road, so they are small and
 * quiet. A box whose minimum is met recedes rather than disappearing: the
 * day should read as what is left, without hiding what is done.
 */
function BoxRow({
  a, day, config, onChange, onEnter, toast,
}: {
  a: Activity
  day: Day
  config: Config
  onChange: (fn: (d: Day) => Day) => void
  onEnter: () => void
  toast: ReturnType<typeof useToast>
}) {
  const t = target(a, day, config)
  const m = mins(a, day)
  const over = Math.max(0, m - t)
  const span = Math.max(t, m) || 1
  const done = Math.min(m, t)
  const resting = t === 0
  const complete = !resting && m >= t

  const cls = ['', resting ? 'off' : '', complete ? 'done' : ''].join(' ').trim()

  return (
    <li className={cls || undefined}>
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
          onChange={(n) => onChange((d) => withMinutes(d, a.id, n))}
          onEnter={onEnter}
        />
        min
      </div>
      <div className="btns">
        <button
          type="button"
          className="act"
          disabled={resting || m >= t}
          onClick={() => onChange((d) => withMinutes(d, a.id, t))}
        >
          Full
        </button>
        <button
          type="button"
          className="act"
          disabled={m === 0}
          onClick={() => {
            const before = m
            onChange((d) => withMinutes(d, a.id, 0))
            toast.show(`${a.name} cleared`, () => onChange((d) => withMinutes(d, a.id, before)))
          }}
        >
          Clear
        </button>
      </div>
    </li>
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
