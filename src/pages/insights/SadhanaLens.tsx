import { useMemo } from 'react'
import { Columns, DataTable, Figure, TimeLine } from '../../components/charts'
import { formatDay, fromMinutes, hm } from '../../lib/date'
import { isTracked, mins } from '../../lib/day'
import { evaluateBadges, type BadgeDay } from '../../lib/sadhana/badges'
import { PROGRAM_SECTIONS, barometerTier, scoreDay, type ScoreComponent } from '../../lib/sadhana/scoring'
import { sadhanaSeries, sadhanaSummary } from '../../lib/insights/sadhana'
import type { Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'

const LABELS: Record<ScoreComponent, string> = {
  wake: 'Wake-up',
  sleep: 'In bed',
  hearing: 'Hearing',
  reading: 'Reading',
  seva: 'Sevā',
  japa: 'Japa',
  morningProgram: 'Morning program',
}

export function SadhanaLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()

  const rows = useMemo(
    () => sadhanaSeries(activities, dayFor, config, range, today),
    [activities, dayFor, config, range, today],
  )
  const summary = useMemo(() => sadhanaSummary(rows), [rows])

  // Badges read the whole history, not the range — a lifetime is a lifetime.
  const badges = useMemo(() => {
    const live = activities.filter((a) => a.enabled)
    const minutesOf = (day: typeof stored[string]) => (id: string) => {
      const a = live.find((x) => x.id === id)
      return a ? mins(a, day) : 0
    }
    const history: BadgeDay[] = Object.values(stored)
      .filter((d) => isTracked(d))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => {
        const get = minutesOf(d)
        const score = scoreDay(d, config, get)
        return {
          date: d.date,
          score,
          japaRounds: d.japaRounds ?? 0,
          hearingMinutes: get('hear'),
          readingMinutes: get('read'),
          sevaMinutes: get('seva'),
          wakeAt: d.wakeAt,
          morningProgramScore: score.components.morningProgram ?? 0,
        }
      })
    return evaluateBadges(history, config.devoteeType, today)
  }, [stored, activities, config, today])

  const tier = barometerTier(summary.meanScore)
  const waking = config.immersionBasis === 'waking'
  const logged = rows.filter((r) => !r.isToday && r.logged)

  if (!logged.length) {
    return <p className="empty wide">Nothing was recorded in {range.label}. Try a wider range.</p>
  }

  const programRows = PROGRAM_SECTIONS.map((spec) => {
    const attended = logged.filter((r) => {
      const day = dayFor(r.date)
      return Boolean(day.morningProgram[spec.key])
    }).length
    return { spec, attended, share: attended / logged.length }
  })

  return (
    <>
      <Figure
        wide
        title={`${summary.meanScore == null ? '—' : summary.meanScore.toFixed(1)} on average over ${range.label}`}
        note={`${summary.loggedDays} of ${summary.days} past days carry an entry. An unlogged day counts as zero, which is how the old app counted it and why the series stays comparable.`}
      >
        <div className="barometer">
          <div>
            <span className="bigscore">{summary.meanScore == null ? '—' : summary.meanScore.toFixed(1)}</span>
            <span className="lab">{tier ?? 'Nothing recorded'}</span>
          </div>
          <div className="bars">
            {(Object.keys(LABELS) as ScoreComponent[]).map((k) => (
              <div className="r" key={k}>
                <span>{LABELS[k]}</span>
                <div className="t2"><i style={{ width: `${summary.component[k]}%` }} /></div>
                <b>{summary.component[k].toFixed(0)}</b>
              </div>
            ))}
          </div>
        </div>
        <div className="streaks" style={{ marginTop: 18 }}>
          <Stat value={summary.medianWake ?? '—'} label="Median wake-up" />
          <Stat value={summary.medianSleep ?? '—'} label="Median bedtime" />
          <Stat value={summary.medianRounds == null ? '—' : String(summary.medianRounds)} label="Median rounds" />
          <Stat value={`${summary.meanImmersion.toFixed(1)}%`} label="Mean immersion" />
          <Stat value={String(summary.bloopDays)} label="Blooped days" lit={summary.bloopDays === 0} />
          <Stat value={String(summary.bloopFreeRun)} label="Bloop-free run" lit={summary.bloopFreeRun > 0} />
        </div>
      </Figure>

      <Figure
        title="The score, day by day"
        note="A day with nothing recorded sits on zero, because that is how it counts."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 's', label: 'Score' }, { key: 'i', label: 'Immersion' }]}
            rows={rows.map((r) => ({
              d: formatDay(r.date),
              s: r.logged ? (r.score.overall?.toFixed(1) ?? '—') : '0.0',
              i: r.logged ? `${r.immersion.toFixed(1)}%` : '0%',
            }))}
          />
        }
      >
        <TimeLine
          format={(v) => v.toFixed(0)}
          max={100}
          markLast
          series={[{
            id: 'score',
            name: 'Sādhana score',
            colour: 'var(--s)',
            area: true,
            points: rows.map((r) => ({ x: r.date, y: r.isToday && !r.logged ? null : r.logged ? r.score.overall : 0 })),
          }]}
        />
      </Figure>

      <Figure
        title={`Immersion averaged ${summary.meanImmersion.toFixed(1)}% of the ${waking ? 'waking ' : ''}day`}
        note={`Japa from its rounds and every other spiritual box, over ${waking ? 'the hours awake' : 'the full 24 hours'}. The morning program is scored, not counted here.`}
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'i', label: 'Immersion' }, { key: 'm', label: 'Minutes' }]}
            rows={rows.map((r) => ({
              d: formatDay(r.date),
              i: `${r.immersion.toFixed(1)}%`,
              m: hm(r.immersionMinutes),
            }))}
          />
        }
      >
        <TimeLine
          format={(v) => `${v.toFixed(0)}%`}
          markLast
          series={[{
            id: 'immersion',
            name: 'Immersion',
            colour: 'var(--m)',
            area: true,
            points: rows.map((r) => ({ x: r.date, y: r.isToday && !r.logged ? null : r.logged ? r.immersion : 0 })),
          }]}
        />
      </Figure>

      <Figure
        title={roundsTitle(logged)}
        note="The line is the rounds chanted; the dashed line is the target that day, which rises on Ekādaśī."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'r', label: 'Rounds' }, { key: 't', label: 'Target' }]}
            rows={rows.map((r) => ({ d: formatDay(r.date), r: r.rounds ?? '—', t: r.roundTarget }))}
          />
        }
      >
        <TimeLine
          format={(v) => v.toFixed(0)}
          markLast
          integer
          series={[
            {
              id: 'target',
              name: 'Target',
              colour: 'var(--mute)',
              dashed: true,
              points: rows.map((r) => ({ x: r.date, y: r.roundTarget })),
            },
            {
              id: 'rounds',
              name: 'Rounds',
              colour: 'var(--s)',
              points: rows.map((r) => ({ x: r.date, y: r.rounds })),
            },
          ]}
        />
      </Figure>

      <Figure
        title="How often each part of the morning program was kept"
        note={`Over the ${logged.length} logged days in range.`}
        table={
          <DataTable
            columns={[{ key: 'p', label: 'Part', lead: true }, { key: 'n', label: 'Days' }, { key: 's', label: 'Share' }]}
            rows={programRows.map((p) => ({
              p: p.spec.label,
              n: p.attended,
              s: `${Math.round(p.share * 100)}%`,
            }))}
          />
        }
      >
        <Columns
          format={(v) => `${Math.round(v)}%`}
          colour="var(--s)"
          max={100}
          empty="No part of the morning program was recorded as attended in this range."
          bars={programRows.map((p) => ({
            key: p.spec.key,
            label: p.spec.label.split(' ')[0],
            value: p.share * 100,
            title: `${p.spec.label}: ${p.attended} of ${logged.length} days`,
          }))}
        />
      </Figure>

      <Figure
        title="When the day began and ended"
        note="Bedtimes after midnight are drawn past 24:00, so a late night reads as late rather than early."
        table={
          <DataTable
            columns={[{ key: 'd', label: 'Day', lead: true }, { key: 'w', label: 'Woke' }, { key: 's', label: 'In bed' }]}
            rows={rows.map((r) => ({
              d: formatDay(r.date),
              w: r.wakeMinutes == null ? '—' : fromMinutes(r.wakeMinutes),
              s: r.sleepMinutes == null ? '—' : nightClock(r.sleepMinutes),
            }))}
          />
        }
      >
        <TimeLine
          format={nightClock}
          min={0}
          max={30 * 60}
          // Six-hour marks, so the axis reads as a clock rather than as
          // whatever fractions of the range happened to divide evenly.
          axis={[0, 6, 12, 18, 24, 30].map((h) => h * 60)}
          series={[
            {
              id: 'wake',
              name: 'Woke',
              colour: 'var(--m)',
              points: rows.map((r) => ({ x: r.date, y: r.wakeMinutes })),
            },
            {
              id: 'sleep',
              name: 'In bed',
              colour: 'var(--b)',
              points: rows.map((r) => ({ x: r.date, y: r.sleepMinutes })),
            },
          ]}
        />
      </Figure>

      <Figure
        wide
        title={`${badges.filter((b) => b.active).length} seals are live, ${badges.reduce((s, b) => s + b.timesWon, 0)} have ever been won`}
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
        <div className="seals">
          {badges.map((b) => (
            <div className={b.active ? 'seal on' : 'seal'} key={b.def.id}>
              <span className="disc" aria-hidden="true">{b.def.emoji}</span>
              <span>
                <b>{b.def.name}</b>
                <span>
                  {b.active
                    ? `Live, ${b.currentRun} ${b.currentRun === 1 ? 'day' : 'days'} running`
                    : b.timesWon > 0
                      ? `${b.def.description}. Best run ${b.bestRun}.`
                      : `${b.currentRun} of the ${b.def.days} days needed`}
                </span>
              </span>
              {b.timesWon > 0 && <span className="won">×{b.timesWon}</span>}
            </div>
          ))}
        </div>
      </Figure>
    </>
  )
}

/** A clock that keeps going past midnight, so a 02:15 bedtime reads as late. */
function nightClock(minutes: number): string {
  return minutes >= 24 * 60 ? `${fromMinutes(minutes)} +1` : fromMinutes(minutes)
}

function Stat({ value, label, lit }: { value: string; label: string; lit?: boolean }) {
  return (
    <div className={lit ? 'stk lit' : 'stk'}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  )
}

function roundsTitle(logged: Array<{ rounds: number | null; roundTarget: number }>): string {
  const withRounds = logged.filter((r) => r.rounds != null)
  if (!withRounds.length) return 'Japa rounds'
  const hit = withRounds.filter((r) => (r.rounds ?? 0) >= r.roundTarget).length
  const beyond = withRounds.reduce((s, r) => s + Math.max(0, (r.rounds ?? 0) - r.roundTarget), 0)
  return `The round target was reached on ${hit} of ${withRounds.length} days${beyond ? `, with ${beyond} rounds beyond it` : ''}`
}
