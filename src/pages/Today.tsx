import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { Mala, tallyCategories } from '../components/Mala'
import {
  Immersion, JapaStrand, MorningProgramLamps, ScoreCard, WakeAndBed,
} from '../components/sadhana'
import { DateField, Info, NumberField, SkyBand, Toggle } from '../components/ui'
import { DictateButton, DictationHint, useDictation } from '../components/Dictate'
import { Thread } from '../components/Thread'
import { addDays, formatDay, fromKey, hm, isDayKey } from '../lib/date'
import {
  BOX_MAX_MINUTES, JAPA_ID, exactMinutes, isOffDay, logged, met, mins, minutesReader, openMinutes, roundsForMinutes,
  target, toward, withJapaMinutes, withMinutes, withProgram,
} from '../lib/day'
import { routineMinutes, spiritualMinutes } from '../lib/sadhana/immersion'
import { scoreDay } from '../lib/sadhana/scoring'
import { newEntry } from '../lib/journal'
import { isSaveKey, saveHint, useDraft } from '../lib/drafts'
import { useStore } from '../state/store'
import { TagPicker } from '../components/Tags'
import { useToast } from '../state/toasts'
import { usePageTitle } from '../lib/title'
import type { Activity, CategoryKey, Config, Day } from '../lib/types'


function paranaLabel(parana: { from: string; to: string | null }): string {
  const [d0, t0] = parana.from.split('T')
  const day0 = formatDay(d0, { year: undefined })
  if (!parana.to) return `pāraṇa ${day0}, after ${t0}`
  const [d1, t1] = parana.to.split('T')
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
  const longDate = formatDay(date, { month: 'long', year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })
  usePageTitle(isToday ? `Today, ${longDate}` : longDate)

  const boxes = useMemo(() => activities.filter((a) => a.enabled), [activities])
  const minutesOf = useMemo(() => minutesReader(activities, day), [activities, day])

  const change = useCallback(
    (fn: (d: Day) => Day) => updateDay(date, fn),
    [updateDay, date],
  )

  // Before noon, the bedtime on today's page is last night's. Going to bed
  // at 02:30 and logging it then must file it on the day that ended, not on
  // the new date, where it would read as a night a day late.
  const beforeNoon = new Date().getHours() < 12
  const lastNightDate = addDays(date, -1)
  const lastNight = useMemo(
    () => isToday && beforeNoon
      ? {
          label: 'Last night, in bed at',
          day: dayFor(lastNightDate),
          onChange: (fn: (d: Day) => Day) => updateDay(lastNightDate, fn),
        }
      : undefined,
    [isToday, beforeNoon, dayFor, lastNightDate, updateDay],
  )

  const score = useMemo(() => scoreDay(day, config, minutesOf), [day, config, minutesOf])
  const open = openMinutes(boxes, day, config)
  const engaged = logged(boxes, day)
  // What was given splits exactly in two: the part that went toward a
  // minimum, and the rest, which is beyond — boxes resting today included.
  const towardMin = toward(boxes, day, config)
  const beyond = Math.max(0, engaged - towardMin)
  const asked = boxes.filter((a) => target(a, day, config) > 0)
  // The heading follows the day's own type: a calendar Ekādaśī switched to a
  // regular day has none, and one marked by hand has one, with the
  // calendar's name and pāraṇa when it knows them.
  const listed = calendar?.get(date) ?? null
  const ek = day.type === 'ek' ? { name: listed?.name ?? null, parana: listed?.parana ?? null } : null
  const off = isOffDay(day, config)

  const when = fromKey(date)
  const weekday = when.toLocaleDateString('en-IN', { weekday: 'long' })
  const dayMonth = when.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })
  const thisYear = date.slice(0, 4) === today.slice(0, 4)

  const listRef = useRef<HTMLDivElement>(null)
  const focusBox = useCallback((id: string) => {
    const el = listRef.current?.querySelector<HTMLInputElement>(`#box-${id}`)
    if (!el) return
    const group = el.closest<HTMLElement>('.cgroup')?.dataset.cat
    if (group) setShut((s) => (s.has(group) ? new Set([...s].filter((k) => k !== group)) : s))
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus({ preventScroll: true })
    })
  }, [])
  const focusCategory = useCallback((key: CategoryKey) => {
    setShut((s) => (s.has(key) ? new Set([...s].filter((k) => k !== key)) : s))
    listRef.current?.querySelector(`#cat-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  /* Enter moves to the next box down the page: the next entry field in
     document order, whichever category it sits in. */
  const nextBox = useCallback((id: string) => {
    const inputs = [...(listRef.current?.querySelectorAll<HTMLInputElement>('input.eIn') ?? [])]
    const here = inputs.findIndex((el) => el.id === `box-${id}`)
    const next = here >= 0 ? inputs[here + 1] : undefined
    if (!next) return
    const group = next.closest<HTMLElement>('.cgroup')?.dataset.cat
    if (group) {
      // A folded group opens first, so the field can take the cursor.
      setShut((s) => (s.has(group) ? new Set([...s].filter((k) => k !== group)) : s))
      requestAnimationFrame(() => next.focus())
    } else next.focus()
  }, [])

  /* The boxes, kept in their own order but gathered under their category.
     Order follows CATEGORIES, and within a group the box's own position. */
  const groups = useMemo(() => {
    const tallies = tallyCategories(boxes, day, config)
    return tallies.map((t) => ({ ...t, items: boxes.filter((a) => a.category === t.key) }))
  }, [boxes, day, config])

  /* A group whose minimums are already met, or that rests today, starts
     folded, so the page opens on what is left to do. It is decided once per
     day shown, never while a thread is being drawn. */
  const [shutFor, setShutFor] = useState(date)
  const [shut, setShut] = useState<Set<string>>(
    () => new Set(groups.filter((g) => g.want === 0 || g.got >= g.want).map((g) => g.key)),
  )
  if (shutFor !== date) {
    setShutFor(date)
    setShut(new Set(groups.filter((g) => g.want === 0 || g.got >= g.want).map((g) => g.key)))
  }
  const toggleGroup = (key: string) =>
    setShut((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })

  /* Not every unmet box, which at the start of a day is every box there is —
     the five asking for the most. The whole list is a scroll away. */
  const asking = useMemo(
    () => asked
      .filter((a) => !met(a, day, config))
      .sort((a, b) => (target(b, day, config) - mins(b, day)) - (target(a, day, config) - mins(a, day)))
      .slice(0, 5),
    [asked, day, config],
  )

  return (
    <div className="page today">
      <SkyBand label="The day at a glance" className="todaySky">
        <header className="masthead">
          <div className="dateline">
            <p className="weekday">{weekday}</p>
            <h1>
              {dayMonth}
              {!thisYear && <span className="yr"> {date.slice(0, 4)}</span>}
            </h1>
            {ek && (
              <p className="tithi">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.6 10.4A5 5 0 0 1 5.6 4.4a5 5 0 1 0 6 6z" /></svg>
                <span>
                  {ek.name ? `${ek.name} Mahādvādaśī` : 'Ekādaśī'}
                  {ek.parana && <>, <span className="keep">{paranaLabel(ek.parana)}</span></>}
                </span>
              </p>
            )}
          </div>

          <nav className="daynav" aria-label="Choose a day">
            <button
              type="button"
              className="round"
              aria-label="Previous day"
              onClick={() => navigate(`/day/${addDays(date, -1)}`)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <DateField
              label="Date"
              value={date}
              max={today}
              onChange={(v) => {
                if (isDayKey(v)) navigate(`/day/${v}`)
              }}
            />
            <button
              type="button"
              className="round"
              aria-label="Next day"
              disabled={date >= today}
              onClick={() => navigate(`/day/${addDays(date, 1)}`)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
            {!isToday && (
              <button type="button" className="quiet" onClick={() => navigate('/today')}>
                <span className="full">Back to today</span>
                <span className="short">Today</span>
              </button>
            )}
          </nav>
        </header>

        <div className="hero">
          <Mala activities={boxes} day={day} config={config} isToday={isToday} onPick={focusCategory} onPickBox={(a) => focusBox(a.id)} />

          <div className="state">
            <p className="statement">
              <b>{hm(engaged)}</b>
              <span>{isToday ? 'given today' : 'given that day'}, the time beyond the minimums included</span>
            </p>

            <Given toward={towardMin} beyond={beyond} open={open} />

            <dl className="stats">
              <div>
                <dt>Toward minimums</dt>
                <dd>{hm(towardMin)}</dd>
              </div>
              <div className={beyond > 0 ? 'gold' : undefined}>
                <dt>Beyond minimums</dt>
                <dd>{hm(beyond)}</dd>
              </div>
              <div className={open === 0 && asked.length ? 'done' : undefined}>
                <dt>{isToday ? 'Still open' : 'Left open'}</dt>
                <dd>{asked.length ? (open > 0 ? hm(open) : 'None') : '—'}</dd>
              </div>
            </dl>

            {(!asked.length || open === 0) && (
              <p className="verdict">
                {!asked.length ? 'A day of rest: nothing is asked of it.' : 'Complete. Every minimum met.'}
              </p>
            )}

            <div className="modes" role="group" aria-label="This day">
              <Toggle
                pressed={day.type === 'ek'}
                onChange={(on) => change((d) => ({ ...d, type: on ? 'ek' : 'reg' }))}
                title="Japa asks for the Ekādaśī rounds"
              >
                Ekādaśī
              </Toggle>
              <Toggle
                pressed={off}
                onChange={(on) => change((d) => ({ ...d, off: on }))}
                title="The boxes ask for their non-work minimums"
              >
                Non-work day
              </Toggle>
              <Toggle
                pressed={day.gymOff}
                onChange={(on) => change((d) => ({ ...d, gymOff: on }))}
                title="The gym box is not asked for"
              >
                Gym rest
              </Toggle>
            </div>

            {asking.length > 0 && (
              <div className="asking">
                <h2>Asking for you</h2>
                <div className="chips">
                  {asking.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="chip"
                      style={{ ['--c' as string]: `var(--${a.category})` }}
                      onClick={() => focusBox(a.id)}
                    >
                      {a.name}
                      <b>{hm(target(a, day, config) - mins(a, day))}</b>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </SkyBand>

      <section className="sadhana" aria-labelledby="sadhana-h">
        <div className="secHead">
          <h2 id="sadhana-h">
            Sādhana
            <Info label="the sādhana section">The morning, the rounds and the score. Scores live here and nowhere else.</Info>
          </h2>
        </div>
        <div className="sadGrid">
          <div className="panel instruments">
            <WakeAndBed day={day} onChange={change} bed={lastNight} />
            <JapaStrand day={day} config={config} onChange={change} />
            <MorningProgramLamps
              program={day.morningProgram}
              onChange={(next) => change((d) => withProgram(d, next, config))}
              blooped={day.blooped}
              bloopNote={day.bloopNote}
              onBloop={(blooped, note) => change((d) => ({ ...d, blooped, bloopNote: note }))}
            />
          </div>
          <div className="panel scorePanel">
            <ScoreCard score={score} />
            <Immersion
              day={day}
              config={config}
              spiritual={spiritualMinutes(boxes, minutesOf)}
              total={routineMinutes(day, config, minutesOf, boxes)}
            />
          </div>
        </div>
      </section>

      <section className="boxesSec" aria-labelledby="boxes-h">
        <div className="secHead">
          <h2 id="boxes-h">
            Time boxes
            <Info label="the time boxes">Drag a thread, or type the minutes. A group whose minimums are met folds away; tap its name to open it.</Info>
          </h2>
          <p>
            <b>{hm(engaged)}</b> given, <b>{hm(open)}</b> still open
          </p>
        </div>

        <div className="groups" ref={listRef}>
          {groups.map((g) => (
            <section
              key={g.key}
              id={`cat-${g.key}`}
              data-cat={g.key}
              className={shut.has(g.key) ? 'cgroup shut' : 'cgroup'}
              aria-labelledby={`cat-${g.key}-h`}
              style={{ ['--c' as string]: `var(--${g.key})` }}
            >
              <header className="chead">
                <GroupRing got={g.got} want={g.want} />
                <h3 id={`cat-${g.key}-h`}>
                  <button
                    type="button"
                    className="cToggle"
                    aria-expanded={!shut.has(g.key)}
                    aria-controls={`cat-${g.key}-list`}
                    onClick={() => toggleGroup(g.key)}
                  >
                    {g.name}
                  </button>
                </h3>
                <span className="lab">
                  {g.want === 0 ? 'Resting today' : g.got >= g.want ? `${hm(g.got)}, every minimum met` : `${hm(g.got)} of ${hm(g.want)}`}
                </span>
                <ChevronDown className="cChev" size={20} aria-hidden="true" />
              </header>

              <ul className="ledger" id={`cat-${g.key}-list`} hidden={shut.has(g.key)}>
                {g.items.map((a) => (
                  <Entry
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
      </section>

      <NoteBand key={date} date={date} isToday={isToday} />
    </div>
  )
}

/** A group's minimums as a small ring in its own colour, closed when met. */
function GroupRing({ got, want }: { got: number; want: number }) {
  const r = 15
  const c = 2 * Math.PI * r
  const k = want ? Math.min(1, got / want) : 0
  return (
    <svg className="gRing" viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r={r} className="gTrack" />
      {k > 0 && <circle cx="20" cy="20" r={r} className="gFill" strokeDasharray={`${(k * c).toFixed(2)} ${c.toFixed(2)}`} />}
      {want > 0 && got >= want && <path d="M14.5 20.5l3.6 3.4 7.4-7.6" className="gTick" />}
    </svg>
  )
}

/**
 * Time given, drawn as what it is made of: the minutes that went toward a
 * minimum, then the minutes beyond them in gold. What is still open follows
 * as an empty stretch, so the bar reads as the day asked and the day given.
 */
function Given({ toward: t, beyond, open }: { toward: number; beyond: number; open: number }) {
  const whole = t + beyond + open
  const pct = (n: number) => `${whole ? (n / whole) * 100 : 0}%`
  const label = `${hm(t + beyond)} given: ${hm(t)} toward the minimums and ${hm(beyond)} beyond them`
    + (open > 0 ? `, with ${hm(open)} still open.` : '.')
  return (
    <div className="given" role="img" aria-label={label}>
      <span className="gBar" aria-hidden="true">
        {t > 0 && <i className="gT" style={{ width: pct(t) }} />}
        {beyond > 0 && <i className="gB" style={{ width: pct(beyond) }} />}
        {open > 0 && <i className="gO" style={{ width: pct(open) }} />}
      </span>
      <span className="gKey" aria-hidden="true">
        <span><i className="gT" />Toward</span>
        <span><i className="gB" />Beyond</span>
        {open > 0 && <span><i className="gO" />Open</span>}
      </span>
    </div>
  )
}

/**
 * One box, as a line in a ledger: its name, its thread, the number and where
 * it stands. The number is the way in for a keyboard; the thread is the way in
 * for a hand. A met box stays in its place rather than disappearing: the day
 * should read as what is left, without hiding what is done.
 */
function Entry({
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
  const resting = t === 0
  const complete = !resting && m >= t
  // Japa is given in whole rounds: its minutes move a round at a time and
  // write the round count as they go.
  const japa = a.id === JAPA_ID && config.minutesPerRound > 0
  const perRound = config.minutesPerRound
  const set = (n: number) => onChange((d) => (japa ? withJapaMinutes(d, n, config) : withMinutes(d, a.id, n)))

  const cls = ['entry', resting ? 'off' : '', complete ? 'done' : '', japa ? 'japa' : ''].filter(Boolean).join(' ')
  const note = a.id === 'japa' && day.japaRounds != null
    ? `${day.japaRounds} ${day.japaRounds === 1 ? 'round' : 'rounds'} chanted`
    : a.description

  return (
    <li className={cls} style={{ ['--c' as string]: `var(--${a.category})` }}>
      <div className="eName">
        <span className="nm">{a.name}</span>
        {note && <span className="ds">{note}</span>}
      </div>

      <Thread value={m} target={t} onSet={set} />

      <div className="eVal">
        <NumberField
          id={`box-${a.id}`}
          className="eIn"
          label={`${a.name} minutes`}
          value={japa ? Number(exactMinutes(a.id, day).toFixed(2)) : m}
          max={BOX_MAX_MINUTES}
          step={japa ? perRound : 5}
          snap={japa ? (n) => roundsForMinutes(n, config) * perRound : undefined}
          onChange={(n) => set(n ?? 0)}
          onEnter={onEnter}
        />
        <span className="eOf">{resting ? 'min' : `of ${t} min`}</span>
      </div>

      <span className={over > 0 ? 'eStat gold' : complete ? 'eStat met' : 'eStat'}>
        {complete && (
          <svg className="metMark" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="7.2" />
            <path d="M4.9 8.3l2 1.9 4.2-4.3" />
          </svg>
        )}
        {resting
          ? 'Resting today'
          : complete
            ? over > 0 ? `Minimum met, ${hm(over)} beyond` : 'Minimum met'
            : `${hm(t - m)} to go`}
      </span>

      <span className="eActs">
        <button
          type="button"
          className="mini"
          disabled={resting || m >= t}
          onClick={() => set(t)}
        >
          Full
        </button>
        <button
          type="button"
          className="mini"
          disabled={m === 0}
          onClick={() => {
            const before = m
            set(0)
            toast.show(`${a.name} cleared`, () => set(before))
          }}
        >
          Clear
        </button>
      </span>
    </li>
  )
}

/**
 * Quick capture: one field, inline #tags. Keyed on the date where it is used,
 * so a note typed on one day can never be saved under another.
 */
function NoteBand({ date, isToday }: { date: string; isToday: boolean }) {
  const { journal, addEntry, removeEntry } = useStore()
  const toast = useToast()
  const [text, setText, clearText] = useDraft(`note:${date}`)
  const box = useRef<HTMLTextAreaElement>(null)
  const dictation = useDictation(box, text, setText)

  const mine = journal
    .filter((e) => e.date === date)
    .sort((a, b) => b.at.localeCompare(a.at))

  function save() {
    const body = dictation.finish().trim()
    if (!body) return
    const entry = newEntry(new Date(), body, { date })
    addEntry(entry)
    clearText()
    toast.show('Note saved', () => removeEntry(entry.id))
  }

  return (
    <section className="notes" aria-labelledby="notes-h">
      <div className="secHead">
        <h2 id="notes-h">{mine.length ? (isToday ? 'Notes today' : 'Notes that day') : isToday ? 'A note for today' : 'A note for that day'}</h2>
        <p>{mine.length ? `${mine.length} so far.` : 'Whatever is worth keeping.'}</p>
      </div>

      <div className="paper compose">
        <textarea
          ref={box}
          id="note"
          aria-label="Today’s note"
          value={text}
          placeholder="What happened, what you heard, what you want to remember."
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (isSaveKey(e)) {
              e.preventDefault()
              save()
            }
            if (e.key === 'Escape' && dictation.listening) dictation.stop()
          }}
        />
        <TagPicker text={text} setText={setText} />
        <div className="foot">
          <DictationHint dictation={dictation}>
            {['A #tag files it.', saveHint()].filter(Boolean).join(' ')}
          </DictationHint>
          <div className="row">
            <DictateButton dictation={dictation} />
            <button type="button" className="go" disabled={!text.trim() && !dictation.heard} onClick={save}>
              Save note
            </button>
          </div>
        </div>
      </div>

      {mine.length > 0 && (
        <div className="dayNotes">
          {mine.map((e) => (
            <article key={e.id} className={e.pinned ? 'jcard pin' : 'jcard'}>
              <div className="meta">
                <time dateTime={e.at}>
                  {new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </time>
                {e.tags.length > 0 && <span className="tags">{e.tags.map((t) => `#${t}`).join(' ')}</span>}
              </div>
              <div className="jbody">{e.body}</div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
