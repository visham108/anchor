import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DayRing } from '../components/Mala'
import { Seg } from '../components/ui'
import { formatDay, fromKey, hm } from '../lib/date'
import { orderActivities } from '../lib/day'
import { sadhanaSeries } from '../lib/insights/sadhana'
import { badgeHistory } from '../lib/sadhana/badges'
import {
  clockOf, kpis, sealsInReach, standouts, todayState, weekStrip, windows, type HomeWindow, type Kpi, type Standout,
} from '../lib/home'
import { plural } from '../lib/plural'
import { usePageTitle } from '../lib/title'
import { useStore } from '../state/store'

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
  const figures = useMemo(() => {
    const a = sadhanaSeries(activities, dayFor, config, win.now, today)
    const b = sadhanaSeries(activities, dayFor, config, win.before, today)
    return kpis(a, b, dayFor, config, today)
  }, [activities, dayFor, config, win, today])
  const stand = useMemo(() => standouts(activities, dayFor, config, calendar, win, today), [activities, dayFor, config, calendar, win, today])
  const week = useMemo(() => weekStrip(activities, dayFor, config, today), [activities, dayFor, config, today])
  const seals = useMemo(() => sealsInReach(badgeHistory(stored, activities, config, today), config, today), [stored, activities, config, today])
  const latest = useMemo(() => [...journal].sort((x, y) => y.at.localeCompare(x.at))[0] ?? null, [journal])

  const anything = Object.keys(stored).length > 0 || journal.length > 0
  const when = fromKey(today)
  const weekday = when.toLocaleDateString('en-IN', { weekday: 'long' })
  const dayMonth = when.toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })
  const listed = calendar?.get(today) ?? null

  if (!anything) {
    return (
      <div className="page home">
        <header className="homeHead dateline">
          <p className="weekday">{weekday} {partOfDay(new Date().getHours())}</p>
          <h1>{dayMonth}</h1>
        </header>
        <section className="welcome" aria-labelledby="welcome-h">
          <DayRing activities={live} day={day} config={config}>
            <b>0%</b>
            <span>of today's minimums</span>
          </DayRing>
          <div>
            <h2 id="welcome-h">Begin with today</h2>
            <p>Fill in today's boxes, rounds and morning program, and this page starts to show how your days are going: your score, your japa, when you rise and how much of the day is sādhana.</p>
            <div className="acts">
              <Link className="btn go" to="/today">Start today</Link>
              <Link className="btn" to="/settings?go=import">Bring your history across</Link>
            </div>
          </div>
        </section>
      </div>
    )
  }

  const pct = now.asked ? Math.round((now.met / now.asked) * 100) : 100
  const cta = now.state === 'start' ? 'Start today' : now.state === 'complete' ? 'Look at today' : 'Continue today'
  const lead = now.state === 'start'
    ? 'Nothing in yet today'
    : now.state === 'complete'
      ? 'Every minimum met'
      : `${now.met} of ${plural(now.asked, 'minimum')} met`
  const stretch = `the ${n} days before`

  return (
    <div className="page home">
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

      <section className="homeHero" aria-label="Today">
        <Link to="/today" className="ringLink" aria-label={`Open today: ${lead}`}>
          <DayRing activities={live} day={day} config={config}>
            <b className={now.state === 'complete' ? 'gold' : undefined}><CountUp to={pct} />%</b>
            <span>of today's minimums</span>
          </DayRing>
        </Link>
        <div className="homeNow">
          <p className="homeLead">{lead}</p>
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
              <dt>Woke</dt>
              <dd>{now.wakeAt ?? '—'}</dd>
            </div>
          </dl>
          <Link className="btn go" to="/today">{cta}</Link>
        </div>
      </section>

      <div className="homeBar">
        <h2>At a glance</h2>
        <Seg label="Over the last" value={choice} options={WINDOWS} onChange={setChoice} />
      </div>
      <ul className="kpis" aria-label={`The last ${n} days, set against ${stretch}`}>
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
          label="Rising"
          value={clockOf(figures.wake.value)}
          sub="The middle morning"
          change={delta(figures.wake, 1, (d) => `${hm(Math.abs(d))} ${d < 0 ? 'earlier' : 'later'}`, stretch, true, true)}
          spark={figures.wake.spark.map((v) => (v == null ? null : -v))}
        />
        <KpiCard
          to={`/insights?lens=day&over=${n}`}
          label="Sādhana a day"
          value={figures.sadhana.value == null ? '—' : hm(figures.sadhana.value)}
          sub={figures.sadhana.share == null ? 'Of the time given' : `${Math.round(figures.sadhana.share)}% of the time given`}
          change={delta(figures.sadhana, 1, (d) => hm(Math.abs(d)), stretch)}
          spark={figures.sadhana.spark}
        />
        <KpiCard
          to={`/insights?lens=sadhana&over=${n}`}
          label="Bloop-free"
          value={figures.bloops.run == null ? '—' : `${figures.bloops.run}`}
          unit={figures.bloops.run == null ? undefined : figures.bloops.run === 1 ? 'day' : 'days'}
          sub={figures.bloops.inWindow === 0 ? `No bloops in ${n} days` : `${plural(figures.bloops.inWindow, 'bloop')} in ${n} days`}
          change={figures.bloops.inWindow === figures.bloops.before
            ? null
            : { good: figures.bloops.inWindow < figures.bloops.before, text: `${plural(Math.abs(figures.bloops.inWindow - figures.bloops.before), 'bloop')} ${figures.bloops.inWindow < figures.bloops.before ? 'fewer' : 'more'} than ${stretch}` }}
          alarm={figures.bloops.today}
        />
      </ul>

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
            return (
              <li key={d.date}>
                <Link
                  to={d.isToday ? '/today' : `/day/${d.date}`}
                  className={['wd', d.logged ? 'in' : 'gap', d.isToday ? 'now' : ''].filter(Boolean).join(' ')}
                  aria-label={said}
                >
                  <span className="dn">{d.isToday ? 'Today' : formatDay(d.date, { weekday: 'short', month: undefined, day: undefined, year: undefined })}</span>
                  <b>{d.logged ? (d.score == null ? '·' : d.score.toFixed(0)) : '—'}</b>
                  <span className="wm">
                    {d.blooped && <i className="bl" title="A bloop" />}
                    {d.ekadasi && <i className="ek" title="Ekādaśī" />}
                    {!d.logged && !d.isToday && <span>Fill in</span>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
        {(week.some((d) => d.blooped) || week.some((d) => d.ekadasi)) && (
          <p className="weekKey" aria-hidden="true">
            {week.some((d) => d.blooped) && <span><i className="bl" />A bloop</span>}
            {week.some((d) => d.ekadasi) && <span><i className="ek" />Ekādaśī</span>}
          </p>
        )}
      </section>

      <div className="homePair">
        <section className="card2 sealsNear" aria-labelledby="seals-h">
          <h2 id="seals-h">Seals within reach</h2>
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
          <Link className="more" to="/insights?lens=sadhana">All seals</Link>
        </section>

        <section className="card2 lastNote" aria-labelledby="note-h">
          <h2 id="note-h">The journal</h2>
          {latest ? (
            <Link className="noteLine" to={`/journal/${latest.id}`}>
              <small>{formatDay(latest.date, { weekday: 'short', year: undefined })}</small>
              <span>{latest.title || latest.body.split('\n')[0] || 'Untitled'}</span>
            </Link>
          ) : (
            <p className="cap">Nothing written yet.</p>
          )}
          <Link className="btn" to="/journal">Write a note</Link>
        </section>
      </div>
    </div>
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
function delta(k: Kpi, min: number, say: (d: number) => string, stretch: string, words = false, lowerIsBetter = false): Change | null {
  if (k.value == null || k.before == null) return null
  const d = k.value - k.before
  if (Math.abs(d) < min) return null
  const good = lowerIsBetter ? d < 0 : d > 0
  if (words) return { good, text: `${say(d)} ${lowerIsBetter ? 'than' : d > 0 ? 'more than' : 'fewer than'} ${stretch}` }
  return { good, text: `${d > 0 ? '+' : '−'}${say(Math.abs(d))} on ${stretch}` }
}

function KpiCard({ to, label, value, unit, sub, change, spark, max, alarm }: {
  to: string
  label: string
  value: string
  unit?: string
  sub: string
  change: Change | null
  spark?: Array<number | null>
  max?: number
  alarm?: boolean
}) {
  return (
    <li>
      <Link to={to} className={alarm ? 'kpi alarm' : 'kpi'}>
        <span className="kl">{label}</span>
        <span className="kv"><b>{value}</b>{unit && <small>{unit}</small>}</span>
        <span className="ks">{alarm ? 'A bloop today' : sub}</span>
        {change ? (
          <span className={change.good ? 'kd up' : 'kd down'}>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d={change.good ? 'M6 2 10 8H2z' : 'M6 10 2 4h8z'} /></svg>
            {change.text}
          </span>
        ) : (
          <span className="kd same">Level with before</span>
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
      {lastI >= 0 && <circle cx={x(lastI)} cy={y(values[lastI]!)} r="2.2" />}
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
