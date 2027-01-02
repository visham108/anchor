import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Columns, DataTable, Figure, TimeLine } from '../../components/charts'
import { DayDots, Donut, Gauge, NightLines, Tiles, type Night, type Slice } from '../../components/figures'
import { Reveal, Seg } from '../../components/ui'
import { formatDay, fromMinutes, hm, WEEKDAY_NAMES } from '../../lib/date'
import { badgeHistory, evaluateBadges, type BadgeStatus } from '../../lib/sadhana/badges'
import { barometerTier, type ScoreComponent } from '../../lib/sadhana/scoring'
import { spiritualBoxes } from '../../lib/sadhana/immersion'
import type { Activity } from '../../lib/types'
import {
  bloopRuns, COMPONENTS, nightLength, periodFigures, sadhanaBuckets, sadhanaSeries, sadhanaSummary, scoreByWeekday,
  type Measure, type SadhanaRow,
} from '../../lib/insights/sadhana'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, mean, type Grain } from '../../lib/insights/trend'
import { rangeDays, type Range } from '../../lib/insights/range'
import { dayRows, habits, recordRows } from '../../lib/insights/routine'
import { bloopStatus, type BloopStatus } from '../../lib/home'
import { Chapter, HabitsFigure, habitsTitle, NothingYet, THE_REST } from './parts'
import { useStore } from '../../state/store'
import { plural } from '../../lib/plural'
import { shares } from '../../lib/percent'

const LABELS: Record<ScoreComponent, string> = {
  wake: 'Wake-up',
  sleep: 'In bed',
  hearing: 'Hearing',
  reading: 'Reading',
  seva: 'Sevā',
  japa: 'Japa',
  morningProgram: 'Morning program',
}

/**
 * One colour per component, in the order they stack. Checked as a set for
 * separation in light and dark, adjacent pairs included, and never asked to
 * carry meaning alone: every figure that uses them has a key and a table.
 */
const COLOUR: Record<ScoreComponent, string> = {
  japa: 'var(--k-japa)',
  hearing: 'var(--k-hear)',
  morningProgram: 'var(--k-prog)',
  reading: 'var(--k-read)',
  seva: 'var(--k-seva)',
  wake: 'var(--k-wake)',
  sleep: 'var(--k-sleep)',
}
const BHAKTI: ScoreComponent[] = ['japa', 'hearing', 'morningProgram', 'reading', 'seva']

/**
 * Each practice's colour, by box id. The six share one plot, so they were
 * checked as a set, every pair against every other, in light and in dark.
 * A spiritual box added later takes the ink, and is named where it is drawn.
 */
const PRACTICE_COLOUR: Record<string, string> = {
  japa: 'var(--k-japa)',
  hear: 'var(--k-hear)',
  read: 'var(--k-read)',
  seva: 'var(--k-seva)',
  shloka: 'var(--b)',
  arati: 'var(--k-arati)',
}
/** The practices the score reads; every other spiritual box is immersion only. */
const SCORED = new Set(['japa', 'hear', 'read', 'seva'])
type Unit = 'hours' | 'days' | 'weeks' | 'years'
const UNITS: Array<{ value: Unit; label: string }> = [
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'years', label: 'Years' },
]
const PER: Record<Unit, number> = { hours: 60, days: 1440, weeks: 10080, years: 525600 }

function inUnit(minutes: number, unit: Unit): string {
  const v = minutes / PER[unit]
  // Hours read as they do everywhere else, and past a hundred to the hour.
  if (unit === 'hours') return v >= 100 ? `${Math.round(v).toLocaleString('en-IN')}h` : hm(minutes)
  const digits = unit === 'days' ? 1 : unit === 'weeks' ? 2 : 3
  const word = unit === 'days' ? (v === 1 ? 'day' : 'days') : unit === 'weeks' ? 'wk' : 'yr'
  return `${v.toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits })} ${word}`
}

const pct = (v: number | null | undefined, digits = 1) => (v == null ? '—' : `${v.toFixed(digits)}%`)

export function SadhanaLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()
  const [unit, setUnit] = useState<Unit>('hours')
  const [measure, setMeasure] = useState<Measure>('median')
  const span = useMemo(() => sadhanaSeries(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])
  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(span.length)
  // Japa first, then the other spiritual boxes in their Today order.
  const practices = useMemo<Array<Pick<Activity, 'id' | 'name'>>>(() => {
    const japa = activities.find((a) => a.id === 'japa')
    return [{ id: 'japa', name: japa?.name ?? 'Japa' }, ...spiritualBoxes(activities).slice().sort((a, b) => a.position - b.position)]
  }, [activities])
  const unscored = practices.filter((p) => !SCORED.has(p.id))

  const rows = span
  const nights = useMemo(() => nightsBy(rows, grain), [rows, grain])
  const summary = useMemo(() => sadhanaSummary(rows), [rows])
  const runs = useMemo(() => bloopRuns(rows), [rows])
  const figures = useMemo(() => periodFigures(rows, measure), [rows, measure])
  // The charts below are averages whichever way the period is being read.
  const averages = useMemo(() => periodFigures(rows, 'average'), [rows])
  // Home's own count, so the two never differ: the run of bloops, or the days since the last.
  const sinceBloop = useMemo(() => bloopSaid(bloopStatus(dayFor, today)), [dayFor, today])
  const buckets = useMemo(() => sadhanaBuckets(rows, grain), [rows, grain])
  const weekdays = useMemo(() => scoreByWeekday(rows), [rows])
  const kept = useMemo(
    () => habits(activities, dayRows(activities, dayFor, config, rangeDays(range), today), today, recordRows(activities, stored, dayFor, config, today))
      .filter((h) => h.activity.category === 's'),
    [activities, stored, dayFor, config, range, today],
  )

  // Badges read the whole history, not the range — a lifetime is a lifetime.
  const badges = useMemo(
    () => evaluateBadges(badgeHistory(stored, activities, config, today), config, today),
    [stored, activities, config, today],
  )

  const tier = barometerTier(summary.meanScore)
  const waking = config.immersionBasis === 'waking'
  const logged = rows.filter((r) => !r.isToday && r.logged)

  if (!logged.length) {
    return <NothingYet label={range.label} todayOnly={rows.some((r) => r.isToday && r.logged)} />
  }

  // The period's time, added up: what it held, what was given, and how much of that was sādhana.
  // Today is left out, as everywhere: counted while it is being lived, it would pull every share down each morning.
  const inPeriod = rows.filter((r) => !r.isToday)
  const baseMinutes = inPeriod.reduce((s, r) => s + r.base, 0)
  const givenMinutes = inPeriod.reduce((s, r) => s + (r.logged ? r.totalMinutes : 0), 0)
  const sadhanaMins = inPeriod.reduce((s, r) => s + (r.logged ? r.immersionMinutes : 0), 0)
  const totalImm = baseMinutes ? (givenMinutes / baseMinutes) * 100 : 0
  const sadhanaImm = baseMinutes ? (sadhanaMins / baseMinutes) * 100 : 0
  const share = givenMinutes ? (sadhanaMins / givenMinutes) * 100 : null

  const bhaktiTotal = BHAKTI.reduce((s, k) => s + summary.component[k], 0)
  // One set of shares, for the title, the ring and the table alike.
  const bhakti = shares(BHAKTI.map((k) => summary.component[k]))
  // A day leaves out a part it has no entry for, and the bars count that part as zero.
  const barsBelow = summary.meanScore != null
    && summary.meanScore - COMPONENTS.reduce((s, k) => s + summary.component[k], 0) / COMPONENTS.length >= 0.05
  const bloopFree = figures.bloopFree
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'
  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const newestFirst = rows.filter((r) => !r.isToday || r.logged).slice().reverse()
  // On the lines, a period with nothing logged is a gap rather than a dip to
  // zero, and today is a hollow point of its own. The averages still count
  // an unlogged day as zero.
  const gaps = new Set(buckets.filter((b) => b.loggedDays === 0).map((b) => b.key))
  const pending = buckets.find((b) => b.hasToday)?.key
  const line = { gaps, pending }
  const sealsSaid = sealsTitle(badges.filter((b) => b.active).length, badges.reduce((s, b) => s + b.timesWon, 0))
  // A dot a day while they can be told apart; over years, columns say more.
  const dotted = rows.length <= 400
  const dotDays = rows.filter((r) => !r.isToday || r.logged).map((r) => ({
    date: r.date,
    hit: r.logged ? r.blooped : null,
    title: `${formatDay(r.date, { weekday: 'short' })}: ${!r.logged ? 'not filled in' : r.blooped ? 'a bloop' : 'clear'}${r.isToday ? ' so far' : ''}`,
  }))
  // A practice's line begins in the period that holds its first recorded day
  // in range, so a box begun later is not drawn as months of zeros before it.
  const startsAt = new Map(kept.map((h) => {
    const since = h.since
    return [h.activity.id, since == null ? buckets.length : buckets.reduce((at, b, j) => (b.key <= since ? j : at), 0)] as const
  }))
  const practicePoints = (id: string) =>
    buckets.map((b, j) => ({ x: b.key, y: j < (startsAt.get(id) ?? 0) ? null : b.practice[id] ?? 0 }))

  return (
    <>
      <div className="insBar wide">
        <h2>How the practice is going</h2>
        <Seg label="Draw the charts by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        wide
        title={`${summary.meanScore == null ? '—' : summary.meanScore.toFixed(1)} on average over ${range.label}`}
        note={`${summary.loggedDays} of ${summary.days} past days are filled in. A day not filled in counts as zero.${barsBelow ? ' A part with nothing entered is left out of that day’s score and counts as zero in its bar, so the bars together average a little under it.' : ''}`}
        table={
          <DataTable
            columns={[{ key: 'c', label: 'Component', lead: true }, { key: 'v', label: 'Average' }]}
            rows={[
              { c: 'Overall', v: summary.meanScore == null ? '—' : summary.meanScore.toFixed(1) },
              ...COMPONENTS.map((k) => ({ c: LABELS[k], v: summary.component[k].toFixed(1) })),
            ]}
          />
        }
      >
        <div className="barometer">
          <Gauge value={summary.meanScore} tier={tier} />
          <div className="bars">
            {COMPONENTS.map((k) => (
              <div className="r" key={k}>
                <span>{LABELS[k]}</span>
                <div className="t2"><i style={{ width: `${summary.component[k]}%` }} /></div>
                <b>{summary.component[k].toFixed(0)}</b>
              </div>
            ))}
          </div>
        </div>
      </Figure>

      <Reveal className="wide tray" summary="More on the score">
        <div className="ins inner">
          <Figure
            wide
            title="Score"
            note={`The sādhana score, ${grainWord}, with its highest, lowest and average marked. A day with nothing recorded counts as zero in the average and is a gap in the line; the hollow point is today, still being written.`}
            table={
              <DataTable
                columns={[{ key: 'd', label: 'Period', lead: true }, { key: 's', label: 'Score' }, { key: 'n', label: 'Days logged' }]}
                rows={buckets.map((b) => ({ d: tip(b.key), s: b.score.toFixed(1), n: `${b.loggedDays} of ${b.days}` }))}
              />
            }
          >
            <TimeLine
              format={(v) => v.toFixed(0)}
              max={100}
              xLabel={axis}
              tipLabel={tip}
              marks="score"
              average={summary.meanScore}
              series={[{ id: 'score', name: 'Sādhana score', colour: 'var(--s)', area: true, ...line, points: buckets.map((b) => ({ x: b.key, y: b.score })) }]}
            />
          </Figure>

          <Figure
            title={weekdayTitle(weekdays)}
            note="The average score on each day of the week, over the past days in range."
            table={
              <DataTable
                columns={[{ key: 'd', label: 'Day', lead: true }, { key: 's', label: 'Average score' }, { key: 'n', label: 'Days' }]}
                rows={weekdays.map((w) => ({ d: WEEKDAY_NAMES[w.weekday], s: w.score.toFixed(1), n: w.days }))}
              />
            }
          >
            <Columns
              format={(v) => v.toFixed(0)}
              colour="var(--gold)"
              empty="No past day in range to set the weekdays against."
              bars={weekdays.map((w) => ({
                key: String(w.weekday),
                label: WEEKDAY_NAMES[w.weekday],
                value: w.score,
                title: `${WEEKDAY_NAMES[w.weekday]}: ${w.score.toFixed(1)} over ${w.days} ${w.days === 1 ? 'day' : 'days'}`,
              }))}
            />
          </Figure>

          <Figure
            title={bhaktiTitle(bhakti)}
            note="Each part's share of the bhakti points scored in range: japa, hearing, the morning program, reading and sevā."
            table={
              <DataTable
                columns={[{ key: 'c', label: 'Part', lead: true }, { key: 'v', label: 'Average score' }, { key: 's', label: 'Share' }]}
                rows={BHAKTI.map((k, i) => ({ c: LABELS[k], v: summary.component[k].toFixed(1), s: bhaktiTotal ? `${bhakti[i]}%` : '—' }))}
              />
            }
          >
            <Donut
              label="Bhakti contribution"
              format={(v) => v.toFixed(1)}
              size={176}
              centre={<><b>{(bhaktiTotal / BHAKTI.length).toFixed(0)}</b><span>bhakti average</span></>}
              slices={BHAKTI.map((k) => ({ key: k, name: LABELS[k], value: summary.component[k], colour: COLOUR[k] }))}
            />
          </Figure>

          <Figure
            wide
            title={measure === 'average' ? 'The period at a glance: the average day' : 'The period at a glance: the middle day'}
            note={measure === 'average'
              ? 'Minutes and the morning program are averaged over every past day, an unlogged one as zero; clock times and rounds over the days that hold them. A bedtime after midnight is the night of the day before.'
              : 'The middle value of the days filled in, which a few missing or unusual days do not move. Home reads your wake-up time the same way.'}
            aside={<Seg label="Measure" value={measure} options={[{ value: 'median', label: 'Middle' }, { value: 'average', label: 'Average' }]} onChange={setMeasure} />}
          >
            <Tiles
              items={[
                { key: 'wake', value: figures.wake == null ? '—' : fromMinutes(Math.round(figures.wake)), label: 'Wake-up' },
                { key: 'sleep', value: figures.sleep == null ? '—' : clockOf(figures.sleep), label: 'In bed', note: figures.sleep != null && Math.round(figures.sleep) >= 1440 ? 'after midnight' : undefined },
                { key: 'rounds', value: figures.rounds == null ? '—' : figures.rounds.toFixed(1).replace(/\.0$/, ''), label: 'Japa rounds' },
                { key: 'program', value: pct(figures.program, 0), label: 'Morning program' },
                { key: 'hear', value: figures.hearing == null ? '—' : hm(figures.hearing), label: 'Hearing' },
                { key: 'read', value: figures.reading == null ? '—' : hm(figures.reading), label: 'Reading' },
                { key: 'seva', value: figures.seva == null ? '—' : hm(figures.seva), label: 'Sevā' },
                ...unscored.map((p) => {
                  const v = figures.practice[p.id]
                  return { key: p.id, value: v == null ? '—' : hm(v), label: p.name, note: 'in immersion, not the score' }
                }),
                { key: 'bloops', value: String(figures.bloops), label: 'Bloops', note: `in ${summary.loggedDays} logged days` },
                { key: 'free', value: String(bloopFree), label: 'Bloop-free days', note: sinceBloop, lit: figures.bloops === 0 },
                { key: 'rate', value: pct(figures.bloopRate), label: 'Bloop rate' },
                { key: 'freeRun', value: runs.longestFree ? dayCount(runs.longestFree.length) : '—', label: 'Longest bloop-free run', note: runs.longestFree ? runSpan(runs.longestFree) : undefined },
                { key: 'bloopRun', value: runs.longestBloop ? dayCount(runs.longestBloop.length) : '—', label: 'Longest run of bloops', note: runs.longestBloop ? runSpan(runs.longestBloop) : 'none in range' },
                { key: 'slip', value: runs.typicalSlip == null ? '—' : dayCount(runs.typicalSlip), label: 'A slip usually lasts', note: runs.afterBloop == null || runs.afterClear == null ? undefined : `${Math.round(runs.afterBloop)}% of bloops are followed by another, against ${Math.round(runs.afterClear)}% of clear days` },
              ]}
            />
          </Figure>
        </div>
      </Reveal>

      <h2 className="chapter wide">Time and immersion</h2>

      <Figure
        wide
        title={`${pct(totalImm)} of the ${waking ? 'waking hours' : 'time'} was given; ${pct(sadhanaImm)} was sādhana`}
        note={`Total immersion counts every box, japa from its rounds. Sādhana immersion counts japa and the other spiritual boxes, and is a part of the total${share != null ? ` — ${Math.round(share)}% of the time given` : ''}. Measured against ${waking ? 'the hours awake' : 'the full 24 hours'} of every past day in range.`}
        aside={<Seg label="Show time in" value={unit} options={UNITS} onChange={setUnit} />}
        table={
          <DataTable
            columns={[{ key: 'k', label: 'Measure', lead: true }, { key: 'v', label: 'Time' }, { key: 's', label: 'Share' }]}
            rows={[
              { k: waking ? 'Hours awake' : 'Hours in the period', v: inUnit(baseMinutes, unit), s: '100%' },
              { k: 'Time given', v: inUnit(givenMinutes, unit), s: pct(totalImm) },
              { k: 'Of which sādhana', v: inUnit(sadhanaMins, unit), s: pct(sadhanaImm) },
              { k: 'Sādhana share of the time given', v: '', s: pct(share, 0) },
            ]}
          />
        }
      >
        <div className="immer">
          <Donut
            label="The period's time"
            digits={1}
            format={(v) => inUnit(v, unit)}
            centre={<><b>{pct(totalImm)}</b><span>total immersion</span></>}
            slices={[
              { key: 'sadhana', name: 'Sādhana', value: sadhanaMins, colour: 'var(--s)' },
              { key: 'rest', name: THE_REST, value: Math.max(0, givenMinutes - sadhanaMins), colour: 'var(--imm-rest)' },
              { key: 'open', name: waking ? 'Awake, not in a box' : 'Not in a box', value: Math.max(0, baseMinutes - givenMinutes), colour: 'var(--track)', hollow: true },
            ] satisfies Slice[]}
          />
          <Tiles
            items={[
              { key: 'total', value: pct(totalImm), label: 'Total immersion', note: `${inUnit(givenMinutes, unit)} given` },
              { key: 'sadhana', value: pct(sadhanaImm), label: 'Sādhana immersion', note: `${inUnit(sadhanaMins, unit)} of sādhana`, lit: true },
              { key: 'share', value: pct(share, 0), label: 'Sādhana share of the total', note: 'of the time given' },
              { key: 'base', value: inUnit(baseMinutes, unit), label: waking ? 'Hours awake' : 'Time in the period', note: `${inPeriod.length} ${inPeriod.length === 1 ? 'day' : 'days'}` },
            ]}
          />
        </div>
      </Figure>

      <Reveal className="wide tray" summary="More on time: immersion and each practice, over the range">
        <div className="ins inner">
          <Figure
            wide
            title="Immersion"
            note={`Total and sādhana immersion, ${grainWord}. The marks name the highest and lowest sādhana immersion; the dotted line is its average.`}
            table={
              <DataTable
                columns={[{ key: 'd', label: 'Period', lead: true }, { key: 't', label: 'Total' }, { key: 's', label: 'Sādhana' }]}
                rows={buckets.map((b) => ({ d: tip(b.key), t: pct(b.totalImmersion), s: pct(b.immersion) }))}
              />
            }
          >
            <TimeLine
              format={(v) => (Number.isInteger(v) ? `${v}%` : `${v.toFixed(1)}%`)}
              xLabel={axis}
              tipLabel={tip}
              marks="sadhana"
              average={sadhanaImm}
              series={[
                { id: 'total', name: 'Total immersion', colour: 'var(--imm-rest)', ...line, points: buckets.map((b) => ({ x: b.key, y: b.totalImmersion })) },
                { id: 'sadhana', name: 'Sādhana immersion', colour: 'var(--s)', area: true, ...line, points: buckets.map((b) => ({ x: b.key, y: b.immersion })) },
              ]}
            />
          </Figure>

          <Figure
            wide
            title={practiceTitle(practices, averages.practice)}
            note={`Minutes a day in each practice, ${grainWord}${grain === 'day' ? '' : ' on average'}. Pick a name below to bring its line forward. A day with nothing recorded counts as zero and is a gap in the line; a practice's line begins on its first day. ${unscored.length ? `${unscored.map((p) => p.name).join(' and ')} count in sādhana immersion, not in the score.` : ''}`}
            table={
              <DataTable
                columns={[{ key: 'd', label: 'Period', lead: true }, ...practices.map((p) => ({ key: p.id, label: p.name }))]}
                rows={buckets.map((b) => ({ d: tip(b.key), ...Object.fromEntries(practices.map((p) => [p.id, hm(b.practice[p.id] ?? 0)])) }))}
              />
            }
          >
            <TimeLine
              format={hm}
              minutes
              xLabel={axis}
              tipLabel={tip}
              series={practices.map((p) => ({ id: p.id, name: p.name, colour: PRACTICE_COLOUR[p.id] ?? 'var(--ink)', ...line, points: practicePoints(p.id) }))}
            />
          </Figure>
        </div>
      </Reveal>

      {/* The rest of the view, a line each: its finding shows, and what is behind it opens. */}
      <Chapter id="rhythm" name="Rhythm" finding={nightTitle(rows)}>
        <Figure
          wide
          title={nightTitle(rows)}
          note={`When you went to bed and when you woke the next morning, ${grainWord}${grain === 'day' ? '' : ' on average, over the nights that hold both'}; the shaded band between is the night's sleep. The average is of the nights that ended on a past day in range. A night under 2 hours or over 14 is taken for a slip in the entry and left out.`}
          table={
            <DataTable
              columns={[{ key: 'd', label: 'Night of', lead: true }, { key: 'b', label: 'In bed' }, { key: 'w', label: 'Woke' }, { key: 'l', label: 'Night sleep' }]}
              rows={nights.map((n) => ({
                d: tip(n.key),
                b: n.bed == null ? '—' : clockOf(n.bed),
                w: n.wake == null ? '—' : clockOf(n.wake),
                l: n.bed != null && n.wake != null && n.wake > n.bed ? hm(n.wake - n.bed) : '—',
              }))}
            />
          }
        >
          <NightLines clock={clockOf} nights={nights.map((n) => ({ ...n, label: axis(n.key) }))} />
        </Figure>
      </Chapter>

      <Chapter id="japa" name="Japa" finding={roundsTitle(inPeriod)}>
        <Figure
          wide
          title={roundsTitle(inPeriod)}
          note={`Rounds chanted, ${grainWord}${grain === 'day' ? '' : ' on average'}; the dashed line is the target, which rises on Ekādaśī.`}
          table={
            <DataTable
              columns={[{ key: 'd', label: 'Period', lead: true }, { key: 'r', label: 'Rounds' }, { key: 't', label: 'Target' }]}
              rows={buckets.map((b) => ({ d: tip(b.key), r: b.rounds == null ? '—' : b.rounds.toFixed(1).replace(/\.0$/, ''), t: b.roundTarget.toFixed(1).replace(/\.0$/, '') }))}
            />
          }
        >
          <TimeLine
            format={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
            xLabel={axis}
            tipLabel={tip}
            marks="rounds"
            average={averages.rounds}
            integer
            series={[
              { id: 'target', name: 'Target', colour: 'var(--mute)', dashed: true, points: buckets.map((b) => ({ x: b.key, y: b.roundTarget })) },
              { id: 'rounds', name: 'Rounds', colour: 'var(--k-japa)', pending, points: buckets.map((b) => ({ x: b.key, y: b.rounds })) },
            ]}
          />
        </Figure>
      </Chapter>

      <Chapter id="bloops" name="Bloops" finding={sinceBloop.charAt(0).toUpperCase() + sinceBloop.slice(1)}>
        <Figure
          title={figures.bloops === 0 ? 'No bloops in range' : `${pct(100 - (figures.bloopRate ?? 0), 0)} of the logged days were bloop-free`}
          note={`Over the ${summary.loggedDays} logged days.  Now: ${sinceBloop}.`}
          table={
            <DataTable
              columns={[{ key: 'k', label: 'Days', lead: true }, { key: 'n', label: 'Count' }]}
              rows={[{ k: 'Bloop-free', n: bloopFree }, { k: 'With a bloop', n: figures.bloops }]}
            />
          }
        >
          <div className="bigFig">
            <p>
              <b>{bloopFree}</b>
              <span>bloop-free {bloopFree === 1 ? 'day' : 'days'} of {summary.loggedDays} logged</span>
            </p>
            <span
              className="thinBar"
              role="img"
              aria-label={`${bloopFree} bloop-free and ${figures.bloops} with a bloop`}
            >
              <i style={{ width: `${summary.loggedDays ? (bloopFree / summary.loggedDays) * 100 : 0}%` }} />
            </span>
          </div>
        </Figure>

        <Figure
          title="How often bloops came"
          note={dotted ? 'A dot for each day, oldest first.' : `Bloops counted ${grainWord}.`}
          table={
            <DataTable
              columns={[{ key: 'd', label: 'Period', lead: true }, { key: 'n', label: 'Bloops' }, { key: 'l', label: 'Days logged' }]}
              rows={buckets.map((b) => ({ d: tip(b.key), n: b.bloops, l: b.loggedDays }))}
            />
          }
        >
          {dotted ? (
            <DayDots
              names={{ hit: 'A bloop', clear: 'Clear' }}
              label={`${plural(dotDays.length, 'day')} from ${formatDay(dotDays[0]!.date)}: ${figures.bloops === 0 ? 'no bloop' : plural(figures.bloops, 'bloop')}.`}
              note={`${formatDay(dotDays[0]!.date, { year: undefined })} to ${formatDay(dotDays[dotDays.length - 1]!.date, { year: undefined })}.${runs.longestFree ? ` The longest clear run was ${dayCount(runs.longestFree.length)}.` : ''}`}
              days={dotDays}
            />
          ) : <Columns
            format={(v) => String(Math.round(v))}
            integer
            colour="var(--f)"
            empty="No bloop was recorded in this range."
            bars={buckets.map((b) => ({ key: b.key, label: axis(b.key), value: b.bloops, title: `${tip(b.key)}: ${b.bloops} ${b.bloops === 1 ? 'bloop' : 'bloops'}` }))}
          />}
        </Figure>
      </Chapter>

      {kept.length > 0 && (
        <Chapter id="habits" name="Habits" finding={habitsTitle(kept, range.label, 'spiritual box')}>
          <HabitsFigure habits={kept} from={range.from} rangeLabel={range.label} what="spiritual box" />
        </Chapter>
      )}

      <Chapter id="seals" name="Seals" finding={sealsSaid}>
        <Figure
          wide
          title={sealsSaid}
          note="A run counts once, not once a day, and can be won again after it breaks. Read over the whole history, not the range."
          table={
            <DataTable
              columns={[
                { key: 'b', label: 'Seal', lead: true },
                { key: 'need', label: 'Days needed' },
                { key: 'run', label: 'Run now' },
                { key: 'best', label: 'Best run' },
                { key: 'won', label: 'Won' },
              ]}
              rows={badges.map((b) => ({
                b: `${b.def.emoji} ${b.def.name}`,
                need: b.def.days,
                run: b.currentRun,
                best: b.bestRun,
                won: b.timesWon,
              }))}
            />
          }
        >
          {badges.some((b) => b.active) && (
            <div className="seals">{badges.filter((b) => b.active).map((b) => <Seal key={b.def.id} b={b} />)}</div>
          )}
          {badges.some((b) => !b.active) && (
            <Reveal className="numbers" summary={`${plural(badges.filter((b) => !b.active).length, 'seal')} not live now`}>
              <div className="seals">{badges.filter((b) => !b.active).map((b) => <Seal key={b.def.id} b={b} />)}</div>
            </Reveal>
          )}
        </Figure>
      </Chapter>

      <Reveal className="wide tray" summary="Every day, one row each">
        <div className="ins inner">
          <Figure
            wide
            title="Day by day"
            note="Newest first. A date opens that day."
          >
            <EntriesTable rows={newestFirst} extra={unscored} />
          </Figure>
        </div>
      </Reveal>
    </>
  )
}

/** Where the bloops stand now, whatever the range: Home's figure, in words. */
function bloopSaid(now: BloopStatus | null): string {
  if (!now?.last) return 'no bloop on record'
  return now.blooping ? `${plural(now.days, 'bloop')} in a row` : `${plural(now.days, 'day')} since the last bloop`
}

/** One seal: live with its run, or how far there is to go. */
function Seal({ b }: { b: BadgeStatus }) {
  return (
    <div className={b.active ? 'seal on' : 'seal'}>
      <span className="disc" aria-hidden="true">{b.def.emoji}</span>
      <span>
        <b>{b.def.name}</b>
        <span>
          {b.active
            ? `Live, ${plural(b.currentRun, 'day')} running`
            : b.timesWon > 0
              ? `${b.def.description}. Best run ${b.bestRun}.`
              : `${b.currentRun} of the ${b.def.days} days needed`}
        </span>
      </span>
      {b.timesWon > 0 && <span className="won">×{b.timesWon}</span>}
    </div>
  )
}

/** "No seal is live, 5 have been won in all"; "1 seal is live, …". */
function sealsTitle(live: number, won: number): string {
  const now = live === 0 ? 'No seal is live' : live === 1 ? '1 seal is live' : `${live} seals are live`
  return `${now}, ${won === 0 ? 'and none has been won yet' : `and ${won} ${won === 1 ? 'has' : 'have'} been won in all`}`
}

/** The old app's entries table: one row a day, every figure that went into the score. */
function EntriesTable({ rows, extra }: { rows: SadhanaRow[]; extra: Array<Pick<Activity, 'id' | 'name'>> }) {
  return (
    <div className="tableWrap entries" tabIndex={0} role="region" aria-label="Every day in the range">
      <table className="table">
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: 'left' }}>Date</th>
            <th scope="col">Bloop</th>
            <th scope="col">Score</th>
            <th scope="col">Wake-up</th>
            <th scope="col">In bed</th>
            <th scope="col">Japa</th>
            <th scope="col">Morning p.</th>
            <th scope="col">Hearing</th>
            <th scope="col">Reading</th>
            <th scope="col">Sevā</th>
            {extra.map((p) => <th scope="col" key={p.id}>{p.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.date} className={r.logged ? undefined : 'none'}>
              <th scope="row" style={{ textAlign: 'left', fontWeight: 500 }}>
                <Link to={`/day/${r.date}`}>{formatDay(r.date, { weekday: 'short' })}</Link>
              </th>
              <td>{!r.logged ? '—' : r.blooped ? <span className="bl">Yes</span> : 'No'}</td>
              <td><b>{r.logged ? (r.score.overall?.toFixed(1) ?? '—') : '0.0'}</b></td>
              <td>{r.wakeMinutes == null ? '—' : fromMinutes(r.wakeMinutes)}</td>
              <td>
                {r.sleepMinutes == null ? '—' : clockOf(r.sleepMinutes)}
                {r.sleepMinutes != null && r.sleepMinutes >= 1440 && <small className="nx">after midnight</small>}
              </td>
              <td>{r.rounds == null ? '—' : `${r.rounds}/${r.roundTarget}`}</td>
              <td>{!r.logged || r.score.components.morningProgram == null ? '—' : r.score.components.morningProgram}</td>
              <td>{r.logged ? hm(r.hearing) : '—'}</td>
              <td>{r.logged ? hm(r.reading) : '—'}</td>
              <td>{r.logged ? hm(r.seva) : '—'}</td>
              {extra.map((p) => <td key={p.id}>{r.logged ? hm(r.practice[p.id] ?? 0) : '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A clock reading for minutes that may run past midnight. */
function clockOf(m: number): string {
  return fromMinutes(((Math.round(m) % 1440) + 1440) % 1440)
}

/**
 * The nights in range, from each day's bedtime to the next day's waking,
 * rolled up by grain. A night is filed under the day it began. Rolled up,
 * both ends are averaged over the same nights, so the time between them is
 * the average night.
 */
function nightsBy(rows: SadhanaRow[], grain: Grain): Night[] {
  const nights = rows.map((r, i) => {
    const next = rows[i + 1]
    const bed = r.logged ? r.sleepMinutes : null
    const wake = next?.logged ? next.wakeMinutes : null
    const asleep = nightLength(bed, wake)
    // Both ends there and no night between them: one of the two is a slip, and nothing says which.
    const slip = bed != null && wake != null && asleep == null
    return { date: r.date, bed: slip ? null : bed, wake: slip || wake == null ? null : wake + 1440, whole: asleep != null, slip }
  })
  return bucketize(nights, grain).map(({ key, rows: all }) => {
    const ns = all.some((n) => n.whole) ? all.filter((n) => n.whole) : all
    const bed = mean(ns.map((n) => n.bed).filter((v): v is number => v != null))
    const wake = mean(ns.map((n) => n.wake).filter((v): v is number => v != null))
    const name = bucketName(key, grain)
    return {
      key,
      label: key,
      bed,
      wake,
      title: bed != null && wake != null && wake > bed
        ? `${name}: in bed ${clockOf(bed)}, up ${clockOf(wake)} · ${hm(wake - bed)}`
        : grain === 'day' && all[0]?.slip ? `${name}: left out, the two times cannot be one night` : `${name}: not enough recorded`,
    }
  })
}

/** The average of the nights that ended on a past day in range: the very nights Home and the Day view read. */
function nightTitle(rows: SadhanaRow[]): string {
  const nights = rows.filter((r) => !r.isToday && nightLength(r.bedBefore, r.wakeMinutes) != null)
  if (!nights.length) return 'The nights'
  const bed = mean(nights.map((r) => r.bedBefore!))!
  const wake = mean(nights.map((r) => r.wakeMinutes! + 1440))!
  return `Nights averaged ${hm(wake - bed)}, from ${clockOf(bed)} to ${clockOf(wake)}`
}

/** "Japa took the most time, 2h 01m a day". */
function practiceTitle(practices: Array<Pick<Activity, 'id' | 'name'>>, figures: Record<string, number | null>): string {
  const live = practices.filter((p) => (figures[p.id] ?? 0) > 0)
  if (!live.length) return 'Each practice, over time'
  const top = live.reduce((a, b) => ((figures[b.id] ?? 0) > (figures[a.id] ?? 0) ? b : a))
  return `${top.name} took the most time, ${hm(figures[top.id] ?? 0)} a day`
}

/** Over every past day, one with no rounds entered being one it was not reached on, as on Home. */
function roundsTitle(past: Array<{ rounds: number | null; roundTarget: number }>): string {
  if (!past.some((r) => r.rounds != null)) return 'Japa rounds'
  const hit = past.filter((r) => r.rounds != null && r.rounds >= r.roundTarget).length
  const beyond = past.reduce((s, r) => s + Math.max(0, (r.rounds ?? 0) - r.roundTarget), 0)
  return `The japa target was reached on ${hit} of ${plural(past.length, 'day')}${beyond ? `, with ${plural(beyond, 'round')} beyond it` : ''}`
}

/** From the shares the ring and the table print, in the order of BHAKTI. */
function bhaktiTitle(share: number[]): string {
  const most = Math.max(...share)
  if (!most) return 'Bhakti contribution'
  return `${LABELS[BHAKTI[share.indexOf(most)]!]} brings the most, ${most}% of the bhakti points`
}

function weekdayTitle(weekdays: Array<{ weekday: number; score: number; days: number }>): string {
  const live = weekdays.filter((w) => w.days > 0)
  if (live.length < 2) return 'By day of the week'
  const best = live.reduce((a, b) => (b.score > a.score ? b : a))
  const worst = live.reduce((a, b) => (b.score < a.score ? b : a))
  if (best.score === worst.score) return 'Every day of the week scores alike'
  return `${WEEKDAY_NAMES[best.weekday]} scores highest, ${WEEKDAY_NAMES[worst.weekday]} lowest`
}

function dayCount(n: number): string {
  const v = Number.isInteger(n) ? String(n) : n.toFixed(1)
  return `${v} ${n === 1 ? 'day' : 'days'}`
}

/** "3 Feb – 14 Apr", or one date for a run of one day. */
function runSpan(r: { from: string; to: string }): string {
  const short = (d: string) => formatDay(d, { year: undefined })
  return r.from === r.to ? short(r.from) : `${short(r.from)} – ${short(r.to)}`
}
