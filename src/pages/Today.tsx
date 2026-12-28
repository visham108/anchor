import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Circle, CircleCheck, Lock, LockOpen, Minus, Plus } from 'lucide-react'
import { Mala, tallyCategories } from '../components/Mala'
import {
  JapaStrand, MorningProgramLamps, ScoreCard, WakeAndBed,
} from '../components/sadhana'
import { DateField, Info, NumberField, SkyBand, Toggle } from '../components/ui'
import { DictateButton, DictationHint, useDictation } from '../components/Dictate'
import { Thread } from '../components/Thread'
import { Fold } from '../components/Fold'
import { addDays, formatDay, fromKey, hm, isDayKey, timeOfDay } from '../lib/date'
import {
  BOX_MAX_MINUTES, JAPA_ID, exactMinutes, isLocked, isOffDay, logged, met, mins, minutesReader, openMinutes, roundsForMinutes,
  target, toward, withJapaMinutes, withMinutes, withParallel, withProgram,
} from '../lib/day'
import { immersionBase, immersionParts, immersionSplit, routineMinutes, sadhanaMinutes, spiritualMinutes } from '../lib/sadhana/immersion'
import { ImmersionBar } from '../components/ImmersionBar'
import { groupSummary, japaSummary, programSummary, scoreSummary, wakeBedSummary } from '../lib/sadhana/summaries'
import { scoreDay } from '../lib/sadhana/scoring'
import { usualBed, usualRounds, usualWake } from '../lib/sadhana/usual'
import { extraLeft, extraWord, todaysExtras } from '../lib/insights/catchup'
import { newEntry } from '../lib/journal'
import { isSaveKey, saveHint, useDraft } from '../lib/drafts'
import { useStore } from '../state/store'
import { TagPicker } from '../components/Tags'
import { useToast } from '../state/toasts'
import { usePageTitle } from '../lib/title'
import { ASKS_SINCE, type Activity, type CategoryKey, type Config, type Day } from '../lib/types'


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
  const { activities, config, calendar, today, days: stored, dayFor, updateDay } = useStore()
  const toast = useToast()

  const date = isDayKey(param) ? param : today
  const isToday = date === today
  const day = dayFor(date)
  const longDate = formatDay(date, { month: 'long', year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })
  usePageTitle(isToday ? `Today, ${longDate}` : longDate)

  const boxes = useMemo(() => activities.filter((a) => a.enabled), [activities])
  const minutesOf = useMemo(() => minutesReader(activities, day), [activities, day])

  /* A day locks at the midnight that ends it, and today when it is locked by
     hand. A locked day can be opened for one visit: leaving it, for another
     day or another page, locks it again. Nothing on a locked day saves. */
  const [openedFor, setOpenedFor] = useState<string | null>(null)
  const lockedByHand = date === today && day.locked === true
  const locked = isLocked(day, today) && openedFor !== date
  const openedNow = isLocked(day, today) && openedFor === date

  const change = useCallback(
    (fn: (d: Day) => Day) => {
      if (!locked) updateDay(date, fn)
    },
    [updateDay, date, locked],
  )

  /* The mark says only that the day is all in, so a locked day takes it too. */
  const entered = day.entered === true

  function flipLock() {
    if (locked) {
      // Today's lock was put on by hand, and comes off the same way; a past
      // day opens for this visit only.
      if (lockedByHand) updateDay(date, (d) => ({ ...d, locked: false }))
      else setOpenedFor(date)
    } else if (openedNow) setOpenedFor(null)
    else updateDay(date, (d) => ({ ...d, locked: true }))
  }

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

  // Today's empty fields offer what the latest 30 recorded days usually held.
  // An offer is never saved by itself: it counts once it is kept or changed.
  const usual = useMemo(
    () => isToday
      ? {
          wake: usualWake(date, dayFor),
          bed: usualBed(lastNight ? lastNightDate : date, dayFor),
          rounds: usualRounds(date, dayFor, day.type),
        }
      : undefined,
    [isToday, date, dayFor, lastNight, lastNightDate, day.type],
  )

  const score = useMemo(() => scoreDay(day, config, minutesOf), [day, config, minutesOf])
  const spiritual = spiritualMinutes(boxes, minutesOf)
  const routineTotal = routineMinutes(day, config, minutesOf, boxes)
  const immBase = immersionBase(day, config)
  const imm = immersionSplit(
    sadhanaMinutes({ japaRounds: day.japaRounds, spiritualMinutes: spiritual, minutesPerRound: config.minutesPerRound }),
    routineTotal,
    immBase,
  )
  const immParts = immersionParts(day, config, minutesOf, boxes)
  const open = openMinutes(boxes, day, config)
  // Time spent in two boxes at once is counted once in what was given.
  const shared = immParts.overlap
  const engaged = Math.max(0, logged(boxes, day) - shared)
  // What was given splits exactly in two: the part that went toward a
  // minimum, and the rest, which is beyond — boxes resting today included.
  // Shared time comes out of what is beyond: each box still meets its
  // minimum with all of its own minutes.
  const towardMin = Math.min(engaged, toward(boxes, day, config))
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

  /* Every card on the page starts folded — the sādhana cards, each group of
     boxes, the notes — so the page opens as a short list that says where the
     day stands, and a card opens when it is asked for. Opening the page again,
     or moving to another day, folds them all again. */
  const [openFor, setOpenFor] = useState(date)
  const [opened, setOpened] = useState<Set<string>>(() => new Set())
  if (openFor !== date) {
    setOpenFor(date)
    setOpened(new Set())
    setOpenedFor(null)
  }
  const toggle = (key: string) =>
    setOpened((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const isOpen = (key: string) => opened.has(key)
  const openFold = useCallback(
    (key: string) => setOpened((s) => (s.has(key) ? s : new Set([...s, key]))),
    [],
  )

  const listRef = useRef<HTMLDivElement>(null)
  const focusBox = useCallback((id: string) => {
    const el = listRef.current?.querySelector<HTMLInputElement>(`#box-${id}`)
    if (!el) return
    const group = el.closest<HTMLElement>('.cgroup')?.dataset.cat
    if (group) openFold(group)
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.focus({ preventScroll: true })
    })
  }, [openFold])
  const focusCategory = useCallback((key: CategoryKey) => {
    openFold(key)
    listRef.current?.querySelector(`#cat-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [openFold])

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
      openFold(group)
      requestAnimationFrame(() => next.focus())
    } else next.focus()
  }, [openFold])

  /* The boxes, kept in their own order but gathered under their category.
     Order follows CATEGORIES, and within a group the box's own position. */
  const groups = useMemo(() => {
    const tallies = tallyCategories(boxes, day, config)
    return tallies.map((t) => ({ ...t, items: boxes.filter((a) => a.category === t.key) }))
  }, [boxes, day, config])

  /* Not every unmet box, which at the start of a day is every box there is —
     the five asking for the most. The whole list is a scroll away. */
  const asking = useMemo(
    () => asked
      .filter((a) => !met(a, day, config))
      .sort((a, b) => (target(b, day, config) - mins(b, day)) - (target(a, day, config) - mins(a, day)))
      .slice(0, 5),
    [asked, day, config],
  )

  /* What today can make up of the last seven days. It is worked out from the
     days that are over, so it stays put while today is filled in. */
  const extras = useMemo(
    () => (isToday ? todaysExtras(activities, stored, dayFor, config, today) : []),
    [isToday, activities, stored, dayFor, config, today],
  )
  const extraFor = new Map(extras.map((i) => [i.activity.id, i.extra]))

  return (
    <div className={locked ? 'page today locked' : 'page today'}>
      <SkyBand label="The day at a glance" className="todaySky">
        <header className="masthead">
          <div className="dateline">
            <p className="weekday">{weekday}</p>
            <div className="dateRow">
              <h1>
                <span className="dm">{dayMonth}</span>
                {!thisYear && <span className="yr"> {date.slice(0, 4)}</span>}
              </h1>
              <button
                type="button"
                className="lockBtn"
                aria-label="Lock this day"
                aria-pressed={locked}
                title={locked ? (lockedByHand ? 'Locked by you: tap to unlock' : 'Locked: tap to open it for this visit') : openedNow ? 'Open for this visit: tap to lock it again' : 'Tap to lock this day'}
                onClick={flipLock}
              >
                {locked ? <Lock size={18} aria-hidden="true" /> : <LockOpen size={18} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="lockBtn enteredBtn"
                aria-label="Everything entered"
                aria-pressed={entered}
                title={entered ? 'Everything entered: tap to take the mark off' : 'Tap once everything for this day is entered'}
                onClick={() => updateDay(date, (d) => ({ ...d, entered: !entered }))}
              >
                {entered ? <CircleCheck size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
              </button>
            </div>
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

        <p className={locked || openedNow ? 'lockLine' : 'lockLine none'} role="status">
          {(locked || openedNow) && (openedNow ? <LockOpen size={15} aria-hidden="true" /> : <Lock size={15} aria-hidden="true" />)}
          <span>
            {locked
              ? lockedByHand ? 'Locked by you. Tap the lock to unlock it.' : 'Locked. Each day locks at midnight; tap the lock to change it.'
              : openedNow ? 'Open for this visit. It locks again when you leave this day.' : ''}
          </span>
        </p>

        <div className="hero">
          <Mala activities={boxes} day={day} config={config} isToday={isToday} onPick={focusCategory} onPickBox={(a) => focusBox(a.id)} />

          <div className="state">
            <p className="statement">
              <b>{hm(engaged)}</b>
              <span>{isToday ? 'given today' : 'given that day'}, the time beyond the minimums included</span>
              {shared > 0 && <span className="shared">{hm(shared)} done in parallel, counted once</span>}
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

            <fieldset className="lockSet modes" disabled={locked} aria-label="This day">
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
            </fieldset>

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

            {extras.length > 0 && (
              <div className="asking makeUp">
                <h2>To make up, from the last 7 days</h2>
                <div className="chips">
                  {extras.map((i) => {
                    const left = extraLeft(i)
                    return (
                      <button
                        key={i.activity.id}
                        type="button"
                        className={left ? 'chip' : 'chip made'}
                        style={{ ['--c' as string]: `var(--${i.activity.category})` }}
                        title={`${hm(i.minimum + i.extra)} in all today, with its minimum`}
                        onClick={() => focusBox(i.activity.id)}
                      >
                        {i.activity.name}
                        <b>{left ? `+${extraWord(i.activity.id, left, config.minutesPerRound)}` : 'Made up'}</b>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </SkyBand>

      <section className="immBand" aria-labelledby="imm-h">
        <div className="secHead">
          <h2 id="imm-h">
            Immersion
            <Info label="immersion">
              Every minute given, and its share of {config.immersionBasis === 'waking' ? 'the hours awake' : 'the whole day'}. Sādhana is japa, from its rounds, and every spiritual box; the rest is every other box, by category. The morning program counts towards the score instead.
            </Info>
          </h2>
        </div>
        <ImmersionBar
          split={imm}
          parts={immParts}
          base={immBase}
          basis={config.immersionBasis === 'waking' ? 'waking' : 'day'}
          empty={`Nothing given ${isToday ? 'yet' : 'this day'}`}
        />
      </section>

      <section className="sadhana" aria-labelledby="sadhana-h">
        <div className="secHead">
          <h2 id="sadhana-h">
            Sādhana
            <Info label="the sādhana section">The morning, the rounds and the score. Scores live here and nowhere else. Tap a card to open it.</Info>
          </h2>
        </div>
        <div className="sadGrid">
          <Fold
            id="sad-wake"
            title="Wake and bed"
            summary={wakeBedSummary(day.wakeAt, (lastNight?.day ?? day).sleepAt, usual)}
            open={isOpen('wake')}
            onToggle={() => toggle('wake')}
          >
            <fieldset className="lockSet" disabled={locked}>
              <WakeAndBed day={day} onChange={change} bed={lastNight} usual={usual} />
            </fieldset>
          </Fold>
          <Fold
            id="sad-japa"
            title="Japa"
            summary={japaSummary(day, config, usual?.rounds)}
            open={isOpen('japa')}
            onToggle={() => toggle('japa')}
          >
            <fieldset className="lockSet" disabled={locked}>
              <JapaStrand day={day} config={config} onChange={change} usual={usual?.rounds} />
            </fieldset>
          </Fold>
          <Fold
            id="sad-program"
            title="Morning program"
            summary={programSummary(day.morningProgram, day.blooped)}
            open={isOpen('program')}
            onToggle={() => toggle('program')}
          >
            <fieldset className="lockSet" disabled={locked}>
              <MorningProgramLamps
                program={day.morningProgram}
                onChange={(next) => change((d) => withProgram(d, next, config))}
                isToday={date === today}
                blooped={day.blooped}
                bloopNote={day.bloopNote}
                onBloop={(blooped, note) => change((d) => ({ ...d, blooped, bloopNote: note }))}
              />
            </fieldset>
          </Fold>
          <Fold
            id="sad-score"
            title="Score"
            summary={scoreSummary(score.overall)}
            open={isOpen('score')}
            onToggle={() => toggle('score')}
            className="scoreFold"
          >
            <ScoreCard score={score} />
          </Fold>
        </div>
      </section>

      <section className="boxesSec" aria-labelledby="boxes-h">
        <div className="secHead">
          <h2 id="boxes-h">
            Time boxes
            <Info label="the time boxes">Every group starts folded; tap its name to open it. Drag a thread, tap plus or minus, or type the minutes.</Info>
          </h2>
          <p>
            <b>{hm(engaged)}</b> given, <b>{hm(open)}</b> still open
          </p>
        </div>

        <div className="groups" ref={listRef}>
          {groups.map((g) => (
            <Fold
              key={g.key}
              id={`cat-${g.key}`}
              cat={g.key}
              className="cgroup"
              style={{ ['--c' as string]: `var(--${g.key})` }}
              lead={<GroupRing got={g.got} want={g.want} />}
              title={g.name}
              summary={groupSummary(g)}
              open={isOpen(g.key)}
              onToggle={() => toggle(g.key)}
            >
              <fieldset className="lockSet" disabled={locked}>
              <ul className="ledger">
                {g.items.map((a) => (
                  <Entry
                    key={a.id}
                    a={a}
                    day={day}
                    config={config}
                    onChange={change}
                    onEnter={() => nextBox(a.id)}
                    toast={toast}
                    extra={extraFor.get(a.id) ?? 0}
                  />
                ))}
              </ul>
              </fieldset>
            </Fold>
          ))}
        </div>
      </section>

      <NoteBand key={date} date={date} isToday={isToday} open={isOpen('notes')} onToggle={() => toggle('notes')} />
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
  a, day, config, onChange, onEnter, toast, extra,
}: {
  a: Activity
  day: Day
  config: Config
  onChange: (fn: (d: Day) => Day) => void
  onEnter: () => void
  toast: ReturnType<typeof useToast>
  /** Minutes to make up beyond the minimum; 0 for none. */
  extra: number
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
  // The thread ends half as far again as the minimum; these go on past it.
  const stepBy = japa ? perRound : 5
  const stepSays = japa ? '1 round' : '5 minutes'
  const given = japa ? exactMinutes(a.id, day) : m

  // Time in this box spent alongside another: all of it, or so many minutes.
  const par = day.parallel?.[a.id]
  const parOn = par != null
  const parMinutes = par == null ? 0 : par === 'all' ? m : Math.round(par / 60)
  const setPar = (v: 'all' | number | null) => onChange((d) => withParallel(d, a.id, v))
  const partGuess = m > 1 ? Math.min(m - 1, Math.max(5, Math.round(m / 2 / 5) * 5)) : 5
  // As many minutes as the box holds is all of it, but not while the number is still being typed.
  const [typing, setTyping] = useState(false)
  const parFull = m > 0 && parMinutes >= m
  const parWhole = par === 'all' || (parFull && !typing)
  // While the amount is being retyped it may be empty for a moment; the mark keeps its last amount.
  const [blank, setBlank] = useState(false)

  const extraToGo = extraLeft({ extra, minimum: t, soFar: m })
  const extraSays = (n: number) => extraWord(a.id, n, perRound)

  const cls = ['entry', resting ? 'off' : '', complete ? 'done' : '', japa ? 'japa' : '', parOn ? 'par' : ''].filter(Boolean).join(' ')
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
        <button
          type="button"
          className="eStep less"
          aria-label={`${stepSays} less, ${a.name}`}
          disabled={given <= 0}
          onClick={() => set(Math.max(0, given - stepBy))}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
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
        <button
          type="button"
          className="eStep more"
          aria-label={`${stepSays} more, ${a.name}`}
          disabled={given + stepBy > BOX_MAX_MINUTES}
          onClick={() => set(given + stepBy)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <span className="eOf">{resting ? 'min' : `of ${t} min`}</span>
      </div>

      <span className={over > 0 ? 'eStat gold' : complete ? 'eStat met' : 'eStat'}>
        {complete && (
          <svg className="metMark" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="7.2" />
            <path d="M4.9 8.3l2 1.9 4.2-4.3" />
          </svg>
        )}
        <span className="eTxt">
        {day.date < (ASKS_SINCE[a.id] ?? '')
          ? m > 0 ? `${hm(m)} given` : 'Not asked for on this day'
          : resting
          ? m > 0 ? `Resting today, ${hm(m)} given` : 'Resting today'
          : complete
            ? over > 0 && !extra ? `Minimum met, ${hm(over)} beyond` : 'Minimum met'
            : `${hm(t - m)} to go`}
        {extra > 0 && !resting && (
          <span className={extraToGo ? 'eMake' : 'eMake made'}>
            {!complete
              ? `then ${extraSays(extra)} to make up`
              : extraToGo
                ? over > 0 ? `${extraSays(extra - extraToGo)} of ${extraSays(extra)} made up` : `${extraSays(extra)} to make up`
                : `${extraSays(extra)} made up${over > extra ? `, ${hm(over - extra)} beyond` : ''}`}
          </span>
        )}
        </span>
      </span>

      <span className="eActs">
        <button
          type="button"
          className="mini parBtn"
          aria-pressed={parOn}
          title="Done alongside another activity: counted in full here, and once in the day's time given"
          onClick={() => setPar(parOn ? null : 'all')}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="8" r="4.2" /><circle cx="10" cy="8" r="4.2" /></svg>
          In parallel
        </button>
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

      {parOn && (
        <div className="ePar" role="group" aria-label={`${a.name} in parallel`}>
          <p className="pLine">
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="8" r="4.2" /><circle cx="10" cy="8" r="4.2" /></svg>
            <span>
              Done alongside another activity. It counts in full here{a.category === 's' ? ' and in sādhana' : ''}, and once in the time given.
            </span>
          </p>
          <span className="pHow">
            <span className="pills" role="group" aria-label="How much of it">
              <button type="button" aria-pressed={parWhole} onClick={() => setPar('all')}>
                All of it{m > 0 ? `, ${hm(m)}` : ''}
              </button>
              <button type="button" aria-pressed={!parWhole} onClick={() => parWhole && setPar(partGuess)}>
                Part of it
              </button>
            </span>
            {!parWhole && (
              <span
                className="pPart"
                onFocus={() => setTyping(true)}
                onBlur={() => {
                  setTyping(false)
                  setBlank(false)
                  if (parFull) setPar('all')
                }}
              >
                <NumberField
                  className="pIn"
                  label={`${a.name} minutes in parallel`}
                  value={blank ? null : parMinutes}
                  max={BOX_MAX_MINUTES}
                  step={5}
                  onChange={(n) => {
                    setBlank(!n)
                    if (n) setPar(n)
                  }}
                />
                <span>min{m > 0 ? ` of ${hm(m)}` : ''}</span>
              </span>
            )}
          </span>
        </div>
      )}
    </li>
  )
}

/**
 * Quick capture: one field, inline #tags. Keyed on the date where it is used,
 * so a note typed on one day can never be saved under another.
 */
function NoteBand({ date, isToday, open, onToggle }: { date: string; isToday: boolean; open: boolean; onToggle: () => void }) {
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
        <h2 id="notes-h">Notes</h2>
      </div>

      <Fold
        id="notes-fold"
        title={isToday ? 'Notes for today' : 'Notes for that day'}
        summary={mine.length ? `${mine.length} so far` : 'Whatever is worth keeping'}
        open={open}
        onToggle={onToggle}
      >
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
                    {timeOfDay(e.at)}
                  </time>
                  {e.tags.length > 0 && <span className="tags">{e.tags.map((t) => `#${t}`).join(' ')}</span>}
                </div>
                <div className="jbody">{e.body}</div>
              </article>
            ))}
          </div>
        )}
      </Fold>
    </section>
  )
}
