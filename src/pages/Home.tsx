import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { DayRing } from '../components/Mala'
import { Seg, SkyBand } from '../components/ui'
import { ImmersionBar, ImmersionDays, type ImmersionDay } from '../components/ImmersionBar'
import { immersionParts, immersionSplit, type ImmersionParts } from '../lib/sadhana/immersion'
import { formatDay, fromKey, hm } from '../lib/date'
import { minutesReader, orderActivities } from '../lib/day'
import { sadhanaSeries, type SadhanaRow } from '../lib/insights/sadhana'
import { badgeHistory } from '../lib/sadhana/badges'
import {
  clockOf, immersionWindow, kpis, lastBloopSaid, overview, sealsInReach, standouts, todayState, weekStrip, windows, type HomeWindow, type BoxFigure, type ImmersionWindow, type Kpi, type Overview, type Standout,
} from '../lib/home'
import { plural } from '../lib/plural'
import { unmarkedDays } from '../lib/entered'
import { usePageTitle } from '../lib/title'
import { useStore } from '../state/store'
import { firstGymDay, gymStats, type GymStats } from '../lib/insights/gym'
import { rangeDays } from '../lib/insights/range'
import { GymKey, GymStrip, gymSummary } from '../components/GymCal'

const KEY = 'anchor.home'
const WINDOWS = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
] as const
type WindowChoice = (typeof WINDOWS)[number]['value']

function remembered(): WindowChoice {
  try {
    const v = localStorage.getItem(KEY)
    if (v === '7' || v === '30' || v === '90') return v
  } catch {
    /* a blocked store just means the default */
  }
  return '30'
}

/** The part of the day, as the greeting says it. */
function partOfDay(hour: number): string {
  if (hour < 4) return 'night'
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

/**
 * Home: today's ring and the way into it, the few figures that matter over a
 * chosen stretch set against the stretch before, what stands out, the week,
 * the seals within reach and the latest note. Every part is a way in.
 */
export function Home() {
  usePageTitle('Home')
  const { activities, config, calendar, today, dayFor, days: stored, journal } = useStore()
  const [choice, setChoice] = useState<WindowChoice>(remembered)
  const n = Number(choice) as HomeWindow

  useEffect(() => {
    try {
      localStorage.setItem(KEY, choice)
    } catch {
      /* nothing to do if the browser will not keep it */
    }
  }, [choice])

  const live = useMemo(() => orderActivities(activities.filter((a) => a.enabled)), [activities])
  const day = dayFor(today)
  const now = todayState(activities, day, config)
  const win = useMemo(() => windows(today, n), [today, n])
  const series = useMemo(() => ({
    now: sadhanaSeries(activities, dayFor, config, win.now, today),
    before: sadhanaSeries(activities, dayFor, config, win.before, today),
  }), [activities, dayFor, config, win, today])
  const figures = useMemo(() => kpis(series.now, series.before, dayFor, config, today), [series, dayFor, config, today])
  const bloop = figures.bloops.now
  const immWin = useMemo(() => immersionWindow(series.now, series.before), [series])
  const todayRow = series.now.find((r) => r.isToday) ?? null
  const todayParts = useMemo(() => immersionParts(day, config, minutesReader(activities, day), activities), [day, config, activities])
  const over = useMemo(() => overview(activities, stored, dayFor, config, win, today), [activities, stored, dayFor, config, win, today])
  const stand = useMemo(() => standouts(activities, dayFor, config, over, calendar, win.now, today), [activities, dayFor, config, over, calendar, win, today])
  const week = useMemo(() => weekStrip(activities, dayFor, config, today), [activities, dayFor, config, today])
  const unmarked = useMemo(() => unmarkedDays(stored, today), [stored, today])
  const seals = useMemo(() => sealsInReach(badgeHistory(stored, activities, config, today), config, today), [stored, activities, config, today])
  const firstGym = useMemo(() => firstGymDay(stored), [stored])
  const gym = useMemo(
    () => (firstGym ? gymStats(activities, dayFor, rangeDays(win.now), today, firstGym) : null),
    [activities, dayFor, win, today, firstGym],
  )
  const latest = useMemo(() => [...journal].sort((x, y) => y.at.localeCompare(x.at))[0] ?? null, [journal])

  const anything = Object.keys(stored).length > 0 || journal.length > 0
  const when = fromKey(today)
  const weekday = when.toLocaleDateString('en-IN', { weekday: 'long' })
  const dayMonth = when.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })
  const listed = calendar?.get(today) ?? null

  if (!anything) {
    return (
      <div className="page home">
        <SkyBand label="Today" className="homeSky welcome">
          <div className="skyText">
            <header className="homeHead dateline">
              <p className="weekday">{weekday} {partOfDay(new Date().getHours())}</p>
              <h1>{dayMonth}</h1>
            </header>
            <h2 id="welcome-h">Begin with today</h2>
            <p>Fill in today's boxes, rounds and morning program, and this page starts to show how your days are going: your score, your japa, when you rise and how much of the day is sādhana.</p>
            <div className="acts">
              <Link className="btn go" to="/today">Start today</Link>
              <Link className="btn ghost" to="/settings?go=import">Bring your history across</Link>
            </div>
          </div>
          <DayRing activities={live} day={day} config={config}>
            <b>{now.roundTarget}</b>
            <span>rounds ahead today</span>
          </DayRing>
        </SkyBand>
      </div>
    )
  }

  const cta = now.state === 'start' ? 'Start today' : now.state === 'complete' ? 'Open today' : 'Continue today'
  const lead = now.state === 'start'
    ? 'Begin the day'
    : now.state === 'complete'
      ? 'Every minimum met'
      : `${now.met} of ${plural(now.asked, 'minimum')} met`
  const stretch = `the ${n} days before`

  return (
    <div className="page home">
      <SkyBand label="Today" className="homeSky homeHero">
        <div className="homeNow">
          <header className="homeHead dateline">
            <p className="weekday">{weekday} {partOfDay(new Date().getHours())}</p>
            <h1>{dayMonth}</h1>
            {day.type === 'ek' && (
              <p className="tithi">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.6 10.4A5 5 0 0 1 5.6 4.4a5 5 0 1 0 6 6z" /></svg>
                <span>{listed?.name ? `${listed.name} Mahādvādaśī` : 'Ekādaśī'}: {plural(now.roundTarget, 'round')} today</span>
              </p>
            )}
          </header>
          <p className="homeLead">{lead}</p>
          {now.state === 'start' && (
            <p className="homeAhead">{plural(now.asked, 'minimum')} and {plural(now.roundTarget, 'round')} ahead of you.</p>
          )}
          <dl className="stats">
            <div>
              <dt>Score today</dt>
              <dd>{now.score == null ? '—' : now.score.toFixed(0)}</dd>
            </div>
            <div className={now.rounds != null && now.rounds >= now.roundTarget ? 'done' : undefined}>
              <dt>Rounds</dt>
              <dd>{now.rounds ?? 0}<span> of {now.roundTarget}</span></dd>
            </div>
            <div>
              <dt>Wake-up</dt>
              <dd>{now.wakeAt ?? '—'}</dd>
            </div>
          </dl>
          <Link className="btn go" to="/today">{cta}</Link>
        </div>
        <Link to="/today" className="ringLink" aria-label={now.state === 'start' ? `${now.roundTarget} rounds ahead today. Open today` : `${now.pct}% of the time asked today. Open today`}>
          <DayRing activities={live} day={day} config={config}>
            {now.state === 'start' ? (
              <>
                <b>{now.roundTarget}</b>{' '}
                <span>rounds ahead today</span>
              </>
            ) : (
              <>
                <b className={now.state === 'complete' ? 'gold' : undefined}><CountUp to={now.pct} />%</b>{' '}
                <span>of the time asked</span>
              </>
            )}
          </DayRing>
        </Link>
      </SkyBand>

      {unmarked.length > 0 && <Unmarked days={unmarked} today={today} />}

      <HomeImmersion
        row={todayRow}
        parts={todayParts}
        win={immWin}
        n={n}
        stretch={stretch}
        waking={config.immersionBasis === 'waking'}
        control={<Seg label="Over the last" value={choice} options={WINDOWS} onChange={setChoice} />}
      />

      <div className="homeBar">
        <h2>At a glance</h2>
        <p className="cap">The last {n} days, set against {stretch}</p>
      </div>
      <Carousel label={`The last ${n} days, set against ${stretch}`}>
        <KpiCard
          to={`/insights?lens=sadhana&over=${n}`}
          label="Sādhana score"
          value={figures.score.value == null ? '—' : figures.score.value.toFixed(1)}
          sub={figures.score.tier ?? 'Nothing recorded'}
          change={delta(figures.score, 1, (d) => d.toFixed(1), stretch)}
          spark={figures.score.spark}
          max={100}
        />
        <KpiCard
          to={`/insights?lens=sadhana&over=${n}`}
          label="Japa target met"
          value={figures.japa.value == null ? '—' : `${figures.japa.value}`}
          unit={`of ${figures.days} days`}
          sub={figures.japa.runNow > 1 ? `${figures.japa.runNow} days running` : figures.japa.runNow === 1 ? 'Met today' : 'No run going'}
          change={delta(figures.japa, 1, (d) => plural(Math.abs(d), 'day'), stretch, true)}
          spark={figures.japa.spark}
        />
        <KpiCard
          to={`/insights?lens=sadhana&over=${n}`}
          label="Wake-up"
          value={clockOf(figures.wake.value)}
          sub="The middle morning"
          change={delta(figures.wake, 1, (d) => `${hm(Math.abs(d))} ${d < 0 ? 'earlier' : 'later'}`, stretch, true, true)}
          spark={figures.wake.spark.map((v) => (v == null ? null : -v))}
        />
        <KpiCard
          to={`/insights?lens=sadhana&over=${n}`}
          label="Sādhana a day"
          value={figures.sadhana.value == null ? '—' : hm(figures.sadhana.value)}
          sub={figures.sadhana.share == null ? 'Of the time given' : `${Math.round(figures.sadhana.share)}% of the time given`}
          change={delta(figures.sadhana, 1, (d) => hm(Math.abs(d)), stretch)}
          spark={figures.sadhana.spark}
        />
        <KpiCard
          to={`/insights?lens=sadhana&over=${n}`}
          label={bloop?.blooping ? 'Bloops in a row' : 'Since the last bloop'}
          value={bloop ? `${bloop.days}` : '—'}
          unit={bloop ? (bloop.days === 1 ? 'day' : 'days') : undefined}
          sub={bloop ? lastBloopSaid(bloop, today) : 'None on record'}
          change={figures.bloops.inWindow === figures.bloops.before
            ? null
            : { good: figures.bloops.inWindow < figures.bloops.before, text: `${figures.bloops.inWindow} in the last ${n} days, ${Math.abs(figures.bloops.inWindow - figures.bloops.before)} ${figures.bloops.inWindow < figures.bloops.before ? 'fewer' : 'more'} than ${stretch}` }}
          level={`${figures.bloops.inWindow} in the last ${n} days, level with ${stretch}`}
          alarm={bloop?.blooping}
        />
      </Carousel>

      {over && <DayOverview o={over} n={n} stretch={stretch} />}

      {gym && <HomeGym s={gym} n={n} />}

      {stand.length > 0 && (
        <section className="standouts" aria-labelledby="stand-h">
          <h2 id="stand-h">Worth knowing</h2>
          <ul>
            {stand.map((s) => <StandoutLine key={s.kind} s={s} stretch={stretch} />)}
          </ul>
        </section>
      )}

      <section className="weekSec" aria-labelledby="week-h">
        <h2 id="week-h">This week</h2>
        <ol className="week">
          {week.map((d) => {
            const name = formatDay(d.date, { weekday: 'short', day: 'numeric', month: undefined, year: undefined })
            const said = d.logged
              ? `${name}: score ${d.score == null ? 'none' : d.score.toFixed(0)}${d.blooped ? ', a bloop' : ''}${d.ekadasi ? ', Ekādaśī' : ''}`
              : `${name}: not filled in`
            const mark = d.entered ? ', everything entered' : ''
            return (
              <li key={d.date}>
                <Link
                  to={d.isToday ? '/today' : `/day/${d.date}`}
                  className={['wd', d.logged ? 'in' : 'gap', d.isToday ? 'now' : ''].filter(Boolean).join(' ')}
                >
                  <span className="sr">{said}{mark}</span>
                  <span className="dn" aria-hidden="true">{d.isToday ? 'Today' : formatDay(d.date, { weekday: 'short', month: undefined, day: undefined, year: undefined })}</span>
                  <span className="wr" aria-hidden="true">
                    <MiniRing value={d.logged && d.score != null ? d.score : null} />
                    <b>{d.logged ? (d.score == null ? '·' : d.score.toFixed(0)) : '—'}</b>
                  </span>
                  <span className="wm" aria-hidden="true">
                    {d.blooped && <i className="bl" title="A bloop" />}
                    {d.ekadasi && <i className="ek" title="Ekādaśī" />}
                    {d.entered && <Check size={13} strokeWidth={2.6} />}
                    {!d.logged && !d.isToday && !d.entered && <span>Fill in</span>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
        {week.some((d) => d.blooped || d.ekadasi || d.entered) && (
          <p className="weekKey" aria-hidden="true">
            {week.some((d) => d.entered) && <span><Check size={13} strokeWidth={2.6} />Everything entered</span>}
            {week.some((d) => d.blooped) && <span><i className="bl" />A bloop</span>}
            {week.some((d) => d.ekadasi) && <span><i className="ek" />Ekādaśī</span>}
          </p>
        )}
      </section>

      <div className="homePair">
        <section aria-labelledby="seals-h">
          <div className="homeBar">
            <h2 id="seals-h">Seals within reach</h2>
            <Link className="more" to="/insights?lens=sadhana">All seals</Link>
          </div>
          <div className="card2 sealsNear">
          {seals.length ? (
            <ul>
              {seals.map((s) => {
                const kept = s.currentRun >= s.def.days
                return (
                  <li key={s.def.id}>
                    <span className="disc" aria-hidden="true">{s.def.emoji}</span>
                    <span className="sn">
                      <b>{s.def.name}</b>
                      <small>{kept ? `Kept, ${plural(s.currentRun, 'day')} running` : `${s.currentRun} of ${s.def.days} days: ${s.def.description.toLowerCase()}`}</small>
                      <span className="sbar" aria-hidden="true"><i style={{ width: `${Math.min(100, (s.currentRun / s.def.days) * 100)}%` }} /></span>
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="cap">No run under way. A seal begins with the first day that qualifies.</p>
          )}
          </div>
        </section>

        <section aria-labelledby="note-h">
          <div className="homeBar">
            <h2 id="note-h">The journal</h2>
            <Link className="more" to="/journal">All notes</Link>
          </div>
          <div className="card2 lastNote">
          {latest ? (
            <Link className="noteLine" to={`/journal/${latest.id}`}>
              <small>{formatDay(latest.date, { weekday: 'short', year: undefined })}</small>
              <span>{latest.title || latest.body.split('\n')[0] || 'Untitled'}</span>
            </Link>
          ) : (
            <p className="cap">Nothing written yet.</p>
          )}
          <Link className="btn" to="/journal">Write a note</Link>
          </div>
        </section>
      </div>
    </div>
  )
}

/** How many are named before the rest are only counted. */
const NAMED = 5

/** Past days not yet marked as entered, latest first, each a way to that day. */
function Unmarked({ days, today }: { days: string[]; today: string }) {
  const shown = days.slice(-NAMED).reverse()
  const more = days.length - shown.length
  return (
    <section className="unmarked" aria-labelledby="unmarked-h">
      <h2 id="unmarked-h">{plural(days.length, 'day')} not marked as entered</h2>
      <ul>
        {shown.map((d) => (
          <li key={d}>
            <Link to={`/day/${d}`}>
              {formatDay(d, { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}
            </Link>
          </li>
        ))}
        {more > 0 && <li className="cap">and {more} earlier</li>}
      </ul>
    </section>
  )
}

interface Change {
  good: boolean
  text: string
}

/**
 * A figure against the window before, in words. Lower is better for some
 * figures, such as waking; an unchanged or unreadable figure says nothing.
 */
/**
 * The gym over the chosen stretch: how many planned days were trained, how
 * often, what is running now, and one mark a day. A rest day is a planned
 * day off, so it never reads as a miss.
 */
function HomeGym({ s, n }: { s: GymStats; n: number }) {
  const days = s.days.filter((g) => g.mark !== 'before')
  const summary = gymSummary(days, s.kept, s.planned)
  const running = s.current > 0
    ? `${plural(s.current, 'planned day')} kept in a row`
    : s.breakNow > 0
      ? `${plural(s.breakNow, 'planned day')} missed in a row`
      : 'Nothing running yet'
  return (
    <section className="gymSec" aria-labelledby="gym-h">
      <div className="homeBar">
        <h2 id="gym-h">The gym</h2>
        <Link className="more" to={`/insights?lens=gym&over=${n}`}>More on the gym</Link>
      </div>
      <div className="card2 homeGym">
      <div className="hgBody">
        <p className="hgCon">
          <b>{s.consistency == null ? '—' : `${Math.round(s.consistency)}%`}</b>
          <span>of planned days trained, {s.kept} of {s.planned}, over the last {n} days</span>
        </p>
        <dl className="hgFacts">
          <div><dt>Sessions a week</dt><dd>{s.perWeek == null ? '—' : s.perWeek.toFixed(1)}</dd></div>
          <div><dt>Now</dt><dd>{running}</dd></div>
          <div><dt>Last trained</dt><dd>{s.daysSince == null ? 'Not yet' : s.daysSince === 0 ? 'Today' : s.daysSince === 1 ? 'Yesterday' : `${s.daysSince} days ago`}</dd></div>
        </dl>
      </div>
      <GymStrip days={days} summary={summary} />
      <GymKey days={days} />
      </div>
    </section>
  )
}

function delta(k: Kpi, min: number, say: (d: number) => string, stretch: string, words = false, lowerIsBetter = false): Change | null {
  if (k.value == null || k.before == null) return null
  const d = k.value - k.before
  if (Math.abs(d) < min) return null
  const good = lowerIsBetter ? d < 0 : d > 0
  if (words) return { good, text: `${say(d)} ${lowerIsBetter ? 'than' : d > 0 ? 'more than' : 'fewer than'} ${stretch}` }
  return { good, text: `${d > 0 ? '+' : '−'}${say(Math.abs(d))} on ${stretch}` }
}

function KpiCard({ to, label, value, unit, sub, change, level, spark, max, alarm }: {
  to: string
  label: string
  value: string
  unit?: string
  sub: string
  change: Change | null
  /** What to say when the figure has not moved; by default, that it is level. */
  level?: string
  spark?: Array<number | null>
  max?: number
  alarm?: boolean
}) {
  return (
    <li>
      <Link to={to} className={alarm ? 'kpi alarm' : 'kpi'}>
        <span className="kl">{label}</span>
        <span className="kv"><b>{value}</b>{unit && <small>{unit}</small>}</span>
        <span className="ks">{sub}</span>
        {change ? (
          <span className={change.good ? 'kd up' : 'kd down'}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d={change.good ? 'M6 2 10 8H2z' : 'M6 10 2 4h8z'} /></svg>
            {change.text}
          </span>
        ) : (
          <span className="kd same">{level ?? 'Level with before'}</span>
        )}
        {spark && <Spark values={spark} max={max} />}
      </Link>
    </li>
  )
}

/** A line with no axes: the shape of the stretch, a gap where a day says nothing. */
function Spark({ values, max }: { values: Array<number | null>; max?: number }) {
  const known = values.filter((v): v is number => v != null)
  if (known.length < 2) return <span className="spark" aria-hidden="true" />
  const lo = max != null ? 0 : Math.min(...known)
  const hi = max ?? Math.max(...known)
  const span = hi - lo || 1
  const w = 100
  const h = 28
  const x = (i: number) => (values.length === 1 ? w / 2 : (i / (values.length - 1)) * w)
  const y = (v: number) => h - 2 - ((v - lo) / span) * (h - 4)
  const parts: string[] = []
  let pen = false
  values.forEach((v, i) => {
    if (v == null) {
      pen = false
      return
    }
    parts.push(`${pen ? 'L' : 'M'} ${x(i).toFixed(2)} ${y(v).toFixed(2)}`)
    pen = true
  })
  const lastI = values.reduce<number>((at, v, i) => (v != null ? i : at), -1)
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={parts.join(' ')} />
      {/* A round cap on a line of no length: a dot that stays round when the line stretches. */}
      {lastI >= 0 && <path className="end" d={`M ${x(lastI).toFixed(2)} ${y(values[lastI]!).toFixed(2)} h 0`} />}
    </svg>
  )
}

function StandoutLine({ s, stretch }: { s: Standout; stretch: string }) {
  if (s.kind === 'mover') {
    return (
      <li>
        <Link to="/insights?lens=day">
          <span className={s.delta > 0 ? 'sd up' : 'sd down'} aria-hidden="true" />
          <span>
            {s.isNew
              ? <><b>{s.name}</b> is new: {hm(s.now)} a day</>
              : <><b>{s.name}</b> {s.delta > 0 ? 'rose' : 'fell'} {hm(Math.abs(s.delta))} a day against {stretch}</>}
          </span>
        </Link>
      </li>
    )
  }
  if (s.kind === 'quiet') {
    return (
      <li>
        <Link to="/today">
          <span className="sd still" aria-hidden="true" />
          <span><b>{s.name}</b> has not been touched in {plural(s.days, 'day')}</span>
        </Link>
      </li>
    )
  }
  const when = s.inDays === 0 ? 'today' : s.inDays === 1 ? 'tomorrow' : `${formatDay(s.date, { weekday: 'short', year: undefined })}, in ${plural(s.inDays, 'day')}`
  return (
    <li>
      <Link to={s.inDays === 0 ? '/today' : `/day/${s.date}`}>
        <span className="sd ek" aria-hidden="true" />
        <span><b>{s.name ? `${s.name} Mahādvādaśī` : 'Ekādaśī'}</b> {when}: {plural(s.rounds, 'round')}</span>
      </Link>
    </li>
  )
}

/** Counts up to a figure once, on arrival; with reduced motion it simply shows it. */
function CountUp({ to }: { to: number }) {
  const [shown, setShown] = useState(() => (calm() ? to : 0))
  useEffect(() => {
    if (calm()) {
      setShown(to)
      return
    }
    let raf = 0
    const start = performance.now()
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 900)
      setShown(Math.round(to * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return <>{shown}</>
}

function calm(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * The figures as a row on a wide screen, and on a phone a carousel of whole
 * cards, one at a time, with a dot for each that says where you are.
 */
function Carousel({ label, children }: { label: string; children: React.ReactNode }) {
  const list = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState(0)
  const count = Array.isArray(children) ? children.filter(Boolean).length : 1
  const step = () => {
    const el = list.current
    const first = el?.children[0] as HTMLElement | undefined
    const second = el?.children[1] as HTMLElement | undefined
    if (!el || !first) return 1
    return second ? second.offsetLeft - first.offsetLeft : first.offsetWidth
  }
  const onScroll = () => {
    const el = list.current
    if (el) setAt(Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / step()))))
  }
  const go = (i: number) => list.current?.scrollTo({ left: i * step(), behavior: calm() ? 'auto' : 'smooth' })
  return (
    <div className="carousel">
      <ul className="kpis" aria-label={label} ref={list} onScroll={onScroll}>
        {children}
      </ul>
      <div className="dots" role="group" aria-label="Figures">
        {Array.from({ length: count }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Figure ${i + 1} of ${count}`}
            aria-current={i === at ? 'true' : undefined}
            onClick={() => go(i)}
          />
        ))}
      </div>
    </div>
  )
}

/** How an average day is spent: sādhana and the rest, side by side. */
/** A change in percentage points, said in words. */
function pointsChange(now: number, before: number | null, stretch: string): { text: string; cls: string } | null {
  if (before == null) return null
  const d = now - before
  if (Math.abs(d) < 0.05) return { text: `level with ${stretch}`, cls: 'same' }
  return { text: `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} points on ${stretch}`, cls: d > 0 ? 'up' : 'down' }
}

/**
 * Immersion, first among the figures: today as one bar across the day, then
 * the chosen stretch — the average day in its two parts, and each day as a
 * column, sādhana at the foot and the rest above.
 */
function HomeImmersion({ row, parts, win, n, stretch, waking, control }: {
  row: SadhanaRow | null
  parts: ImmersionParts
  win: ImmersionWindow
  n: number
  stretch: string
  waking: boolean
  control: ReactNode
}) {
  const base = row?.base ?? 1440
  const split = immersionSplit(row?.logged ? row.immersionMinutes : 0, row?.logged ? row.totalMinutes : 0, base)
  const days: ImmersionDay[] = win.days.map((d) => ({
    ...d,
    label: fromKey(d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
  }))
  const a = win.avg
  const change = a ? pointsChange(a.total, win.before?.total ?? null, stretch) : null
  const said = a
    ? `Each of the last ${n} days and today: total immersion averaged ${a.total.toFixed(1)}%, sādhana ${a.sadhana.toFixed(1)}%, the rest ${a.rest.toFixed(1)}%.`
    : `Each of the last ${n} days and today: nothing recorded yet.`
  return (
    <section className="homeImm" aria-labelledby="himm-h">
      <div className="homeBar">
        <h2 id="himm-h">Immersion</h2>
        {control}
      </div>
      <ImmersionBar
        split={split}
        base={base}
        basis={waking ? 'waking' : 'day'}
        parts={parts}
        given="given today"
        empty="Nothing given yet today"
        action={<Link className="btn ghost small" to="/today">Open today</Link>}
      >
        <div className="immAvg">
          <p className="immAvgHead">
            <span>An average day, the last {n} days</span>
            {change && <small className={`chg ${change.cls}`}>{change.text}</small>}
          </p>
          <dl>
            <div><dt>Total</dt><dd>{a ? `${a.total.toFixed(1)}%` : '—'}</dd></div>
            <div className="sad"><dt><span className="dot" aria-hidden="true" />Sādhana</dt><dd>{a ? `${a.sadhana.toFixed(1)}%` : '—'}</dd></div>
            <div className="rest"><dt><span className="dot" aria-hidden="true" />The rest</dt><dd>{a ? `${a.rest.toFixed(1)}%` : '—'}</dd></div>
            <div><dt>Given a day</dt><dd>{a ? hm(a.minutes) : '—'}</dd></div>
          </dl>
        </div>
        <ImmersionDays days={days} label={said} />
      </ImmersionBar>
    </section>
  )
}

function DayOverview({ o, n, stretch }: { o: Overview; n: number; stretch: string }) {
  const total = o.perDay || 1
  const sDay = o.categories.find((c) => c.key === 's')?.perDay ?? 0
  const share = o.perDay ? Math.round((sDay / o.perDay) * 100) : null
  const said = o.categories.map((c) => `${c.name} ${hm(c.perDay)}`).join(', ')
  return (
    <section className="overview" aria-labelledby="over-h">
      <div className="homeBar">
        <h2 id="over-h">Where the day goes</h2>
        <p className="cap">{o.filled === o.days
          ? `An average day over the last ${n} days`
          : `An average day over the last ${n} days. ${o.filled} are filled in, and the others count as zero.`}</p>
      </div>
      <div className="card2 overMain">
        <div className="overTop">
          <p className="overBig">
            <b>{hm(o.perDay)}</b>
            <span>given a day</span>
          </p>
          <dl className="overStats">
            <div>
              <dt>In sādhana</dt>
              <dd>{share == null ? '—' : `${share}%`}</dd>
            </div>
            <div>
              <dt>Minimums met</dt>
              <dd>{o.metShare == null ? '—' : `${Math.round(o.metShare)}%`}</dd>
            </div>
            <div>
              <dt>Sleep</dt>
              <dd>{o.sleep == null ? '—' : hm(o.sleep)}</dd>
            </div>
          </dl>
        </div>
        <div className="split" role="img" aria-label={`An average day: ${said}`}>
          {o.categories.map((c) => (
            <i key={c.key} style={{ flexGrow: c.perDay / total, background: `var(--${c.key})` }} />
          ))}
        </div>
        <ul className="splitKey">
          {o.categories.map((c) => (
            <li key={c.key}>
              <span className="dot" style={{ background: `var(--${c.key})` }} aria-hidden="true" />
              <span className="sk">{c.name}</span>
              <b>{hm(c.perDay)}</b>
              <Change now={c.perDay} before={c.before} />
            </li>
          ))}
        </ul>
        <div className={o.sadhana.length && o.routine.length ? 'overPair' : 'overPair one'}>
          <BoxList title="Sādhana, practice by practice" boxes={o.sadhana} stretch={stretch} />
          <BoxList title="The rest, box by box" boxes={o.routine} stretch={stretch} />
        </div>
        <p className="cap boxNote">The arrow is against {stretch}, and the tick is the minimum.{o.shared >= 1 && ` ${hm(o.shared)} a day was done in two boxes at once: each box keeps it, and the total counts it once.`}{o.begunLater && ' A box begun part-way through is averaged from its first day, so it can read higher than its category.'}</p>
      </div>
    </section>
  )
}

/** A change in minutes a day, said in words beside its arrow. */
function Change({ now, before }: { now: number; before: number | null }) {
  if (before == null) return <small className="chg same">new</small>
  const d = now - before
  if (Math.abs(d) < 5) return <small className="chg same">level</small>
  return (
    <small className={d > 0 ? 'chg up' : 'chg down'}>
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d={d > 0 ? 'M6 2 10 8H2z' : 'M6 10 2 4h8z'} /></svg>
      {d > 0 ? '+' : '−'}{hm(Math.abs(d))}
    </small>
  )
}

/** How many boxes a list shows before "Show all". */
const BOXES_SHOWN = 5

function BoxList({ title, boxes }: { title: string; boxes: BoxFigure[]; stretch: string }) {
  const [all, setAll] = useState(false)
  if (!boxes.length) return null
  const shown = all ? boxes : boxes.slice(0, BOXES_SHOWN)
  const scale = Math.max(1, ...boxes.map((b) => Math.max(b.perDay, b.minimum)))
  return (
    <div className="boxList">
      <h3>{title}</h3>
      <ul>
        {shown.map((b) => (
          <li key={b.activity.id}>
            <div className="bl1">
              <span className="bn">{b.activity.name}</span>
              <b>{hm(b.perDay)}</b>
              <Change now={b.perDay} before={b.before} />
            </div>
            <span className="bar" aria-hidden="true">
              <i style={{ width: `${(b.perDay / scale) * 100}%`, background: `var(--${b.activity.category})` }} />
              {b.minimum > 0 && <em style={{ left: `${(b.minimum / scale) * 100}%` }} />}
            </span>
            <small className="bl2">
              {b.askedDays
                ? `Minimum ${hm(b.minimum)}, met ${b.metDays} of ${plural(b.askedDays, 'day')}`
                : 'No minimum asked'}
            </small>
          </li>
        ))}
      </ul>
      {boxes.length > BOXES_SHOWN && (
        <button type="button" className="quiet more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${boxes.length}`}
        </button>
      )}
    </div>
  )
}

/** A day's score as a small ring: gold that runs round as far as the score. */
function MiniRing({ value }: { value: number | null }) {
  const r = 19
  const c = 2 * Math.PI * r
  const k = value == null ? 0 : Math.max(0, Math.min(1, value / 100))
  return (
    <svg className="miniRing" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r={r} className="mrTrack" />
      {k > 0 && <circle cx="24" cy="24" r={r} className="mrFill" strokeDasharray={`${(k * c).toFixed(2)} ${c.toFixed(2)}`} />}
    </svg>
  )
}
