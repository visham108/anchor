import { z } from 'zod'
import { addDays, formatDay, hm, weekday } from '../lib/date'
import { clockOf } from '../lib/home'
import { bloopRuns, periodFigures, sadhanaBuckets, sadhanaSeries, scoreByWeekday, sadhanaSummary, counted, median, type Run } from '../lib/insights/sadhana'
import { dayRows, habits, recordRows, settledRows, typicalDay, whatChanged, windowBefore, type DayRow } from '../lib/insights/routine'
import { firstGymDay, gymStats } from '../lib/insights/gym'
import { rangeDays } from '../lib/insights/range'
import { bucketize, defaultGrain, type Grain } from '../lib/insights/trend'
import { badgeHistory, evaluateBadges } from '../lib/sadhana/badges'
import type { RecordView } from './record'
import { Say, WEEKDAYS, boxOf, round, tool, windowOf, type Tool } from './kit'

/** The app's Insights, asked for in words. Every figure is one the app itself draws with. */

const daysArg = z.number().int().min(1).max(800).optional().describe('How many days back from today. 30 when nothing is given.')
const fromArg = z.string().optional().describe('First date, YYYY-MM-DD. Use with to, in place of days.')
const toArg = z.string().optional().describe('Last date, YYYY-MM-DD.')

const clock = (m: number | null) => (m == null ? null : clockOf(m))
const one = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10)
const minutes = (n: number | null) => (n == null ? null : round(n))
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const run = (r: Run | null) => (r ? { days: r.length, from: r.from, to: r.to } : null)

const TOPICS = ['what_changed', 'typical_day', 'habits', 'weekdays', 'sadhana', 'bloops', 'gym', 'seals'] as const
type Topic = (typeof TOPICS)[number]

const ABOUT: Record<Topic, (r: RecordView, w: ReturnType<typeof windowOf>) => unknown> = {
  what_changed: (r, w) => {
    const dates = rangeDays(w.now)
    const rows = (ds: string[]) => dayRows(r.activities, r.dayFor, r.config, ds, r.today)
    const c = whatChanged(r.activities, rows(dates), rows(windowBefore(dates, r.today)))
    if (!c) return { note: 'One of the two stretches has nothing recorded, so there is nothing to compare.' }
    return {
      note: 'Averages over every past day, against the same number of days just before; a day with nothing recorded counts as nothing. Biggest rise first.',
      time_given_per_day: hm(c.now), before: hm(c.before), recorded_days: c.daysNow, recorded_days_before: c.daysBefore,
      boxes: c.boxes.map((b) => ({ box: b.activity.name, minutes_per_day: round(b.now), before: round(b.before), change: round(b.delta), ...(b.isNew ? { new: true } : {}) })),
    }
  },
  typical_day: (r, w) => {
    const t = typicalDay(rowsOf(r, w))
    if (!t) return { note: 'Nothing was recorded in this stretch.' }
    return {
      note: 'Time given on recorded days, time done in parallel counted once.',
      recorded_days: t.days, middle_day: hm(t.median), half_the_days_are_between: `${hm(t.low)} and ${hm(t.high)}`,
      fullest_day: t.fullest ? { date: t.fullest.date, time_given: hm(t.fullest.minutes) } : null,
    }
  },
  habits: (r, w) => ({
    note: 'A box counts as done with any time in it, whether or not its minimum was met. Runs, and when it was last done, are read over the whole record; the rest is of this stretch.',
    boxes: habits(r.activities, rowsOf(r, w), r.today, recordRows(r.activities, r.days, r.dayFor, r.config, r.today)).map((h) => ({
      box: h.activity.name, days_done: h.doneDays, times_a_week: one(h.perWeek), usual_minutes: minutes(h.usual),
      days_in_a_row_now: h.current, longest_run: h.longest, last_done: h.lastDone, days_since: h.daysSince,
    })),
  }),
  weekdays: (r, w) => {
    const settled = settledRows(rowsOf(r, w))
    return {
      note: 'The score counts a day with nothing recorded as zero. Times and time given are from recorded days only.',
      days: scoreByWeekday(series(r, w)).map((d) => {
        const on = settled.filter((x) => weekday(x.date) === d.weekday)
        return {
          weekday: WEEKDAYS[d.weekday], days: d.days, sadhana_score: d.days ? round(d.score) : null,
          time_given_minutes: minutes(mean(on.map((x) => x.minutes))),
          middle_wake_time: clock(median(on.flatMap((x) => (x.wake == null ? [] : [x.wake])))),
          bloops: on.filter((x) => x.blooped).length,
        }
      }),
    }
  },
  sadhana: (r, w) => {
    const rows = series(r, w)
    const s = sadhanaSummary(rows)
    const figures = (measure: 'average' | 'median') => {
      const f = periodFigures(rows, measure)
      return {
        wake_time: clock(f.wake), bed_time: clock(f.sleep), japa_rounds: one(f.rounds),
        minutes: Object.fromEntries(r.activities.filter((a) => f.practice[a.id] != null).map((a) => [a.name, round(f.practice[a.id]!)])),
      }
    }
    return {
      note: 'In averages, a day with nothing recorded counts as zero minutes. The middle day is the median over recorded days, which a few missing days do not move.',
      days_counted: s.days, recorded_days: s.loggedDays,
      score_out_of_100: minutes(s.meanScore),
      score_by_part_out_of_100: Object.fromEntries(Object.entries(s.component).map(([k, v]) => [k, round(v)])),
      immersion_percent: one(s.meanImmersion),
      average: figures('average'), middle_day: figures('median'),
    }
  },
  bloops: (r, w) => {
    const rows = series(r, w)
    const f = periodFigures(rows, 'average')
    const b = bloopRuns(rows)
    return {
      days_with: f.bloops, days_without: f.bloopFree, percent_of_recorded_days: minutes(f.bloopRate),
      longest_run_without: run(b.longestFree), longest_run_of_bloops: run(b.longestBloop),
      a_slip_usually_lasts_days: b.typicalSlip,
      chance_of_another_the_day_after_percent: minutes(b.afterBloop), chance_after_a_clear_day_percent: minutes(b.afterClear),
      dates: rows.filter((x) => !x.isToday && x.logged && x.blooped).map((x) => x.date).slice(-60),
    }
  },
  gym: (r, w) => {
    const g = gymStats(r.activities, r.dayFor, rangeDays(w.now), r.today, firstGymDay(r.days))
    if (!g) return { note: 'The Fitness and yoga box is switched off.' }
    return {
      note: 'Fitness and yoga. Days marked as rest days are not counted against consistency.',
      sessions: g.sessions, planned_days: g.planned, planned_days_trained: g.kept, consistency_percent: minutes(g.consistency),
      rest_days: g.restDays, times_a_week: one(g.perWeek), usual_minutes: minutes(g.usual), total_time: hm(g.totalMinutes),
      planned_days_in_a_row_now: g.current, longest_run: g.longest, missed_in_a_row_now: g.breakNow, longest_break: g.longestBreak,
      last_trained: g.lastTrained, days_since: g.daysSince,
    }
  },
  seals: (r) => ({
    note: 'Seals are won by keeping something up for a number of days in a row. They look at the whole record, whatever days were asked for.',
    seals: evaluateBadges(badgeHistory(r.days, r.activities, r.config, r.today), r.config, r.today).map((b) => ({
      seal: b.def.name, for: b.def.description, days_needed: b.def.days, run_now: b.currentRun, held_now: b.active,
      times_won: b.timesWon, best_run: b.bestRun,
    })),
  }),
}

const series = (r: RecordView, w: ReturnType<typeof windowOf>) => sadhanaSeries(r.activities, r.dayFor, r.config, w.now, r.today)
const rowsOf = (r: RecordView, w: ReturnType<typeof windowOf>): DayRow[] => dayRows(r.activities, r.dayFor, r.config, rangeDays(w.now), r.today)

export const INSIGHT_TOOLS: Tool[] = [
  tool({
    name: 'get_insights',
    title: 'Look for patterns',
    description: 'The app\'s insights on one topic. what_changed: against the days before. typical_day: how full a usual day is. habits: how regular each box is, and runs. weekdays: which weekdays go well. sadhana: score by part, and averages. bloops: runs and what follows a slip. gym: how consistent fitness and yoga are. seals: runs being kept up.',
    needs: 'see_figures',
    writes: false,
    input: { topic: z.enum(TOPICS).describe('Which one.'), days: daysArg, from: fromArg, to: toArg },
    run: async ({ topic, days, from, to }, ctx) => {
      const r = await ctx.record()
      const w = windowOf(days ?? 30, from, to, r.today)
      const about = ABOUT[topic](r, w) as Record<string, unknown>
      return { topic, period: `${w.now.from} to ${w.now.to === r.today ? addDays(r.today, -1) : w.now.to}`, ...about }
    },
  }),
  tool({
    name: 'get_trend',
    title: 'See figures over time',
    description: 'A table with one line per day, week or month: sādhana score, japa rounds, wake and bed times, time given, bloops, and the minutes of any boxes asked for. Use it to spot trends, compare things or work something out that no other tool gives.',
    needs: 'see_figures',
    writes: false,
    input: {
      days: daysArg, from: fromArg, to: toArg,
      every: z.enum(['day', 'week', 'month']).optional().describe('One line for each. Chosen to fit the stretch when left out.'),
      boxes: z.array(z.string()).optional().describe('Boxes to add as columns, by name. ["all"] adds every box.'),
    },
    run: async ({ days, from, to, every, boxes }, ctx) => {
      const r = await ctx.record()
      const w = windowOf(days ?? 30, from, to, r.today)
      const dates = rangeDays(w.now)
      const grain: Grain = every ?? defaultGrain(dates.length)
      if (grain === 'day' && dates.length > 125) throw new Say(`${dates.length} days is too many to list one by one. Ask for every week or month, or for 120 days or fewer.`)
      const all = boxes?.some((b) => b.trim().toLowerCase() === 'all')
      const cols = all ? r.activities.filter((a) => a.enabled) : [...new Set((boxes ?? []).map((b) => boxOf(b, r.activities)))]
      const rows = counted(sadhanaSeries(r.activities, r.dayFor, r.config, w.now, r.today))
      const byDate = new Map(dayRows(r.activities, r.dayFor, r.config, rows.map((x) => x.date), r.today).map((x) => [x.date, x]))
      const summed = sadhanaBuckets(rows, grain)
      const cell = (v: string | number | null) => (v == null ? '-' : String(v))
      const lines = bucketize(rows, grain).map((b, i) => {
        const s = summed[i]!
        const held = b.rows.filter((x) => x.logged)
        const given = b.rows.map((x) => byDate.get(x.date)!)
        const none = !held.length
        // An unrecorded day counts as nothing done, as in the app's charts.
        const perDay = (pick: (x: DayRow) => number) => (none ? null : round(given.reduce((t, x) => t + (x.tracked ? pick(x) : 0), 0) / b.rows.length))
        return [
          b.key, ...(grain === 'day' ? [] : [`${s.loggedDays} of ${s.days}`]),
          none ? null : round(s.score), one(s.rounds),
          clock(median(held.flatMap((x) => (x.wakeMinutes == null ? [] : [x.wakeMinutes])))),
          clock(median(held.flatMap((x) => (x.sleepMinutes == null ? [] : [x.sleepMinutes])))),
          perDay((x) => x.minutes), none ? null : s.bloops, ...cols.map((a) => perDay((x) => x.byBox[a.id] ?? 0)),
        ].map(cell).join(' | ')
      })
      const head = [
        grain === 'day' ? 'date' : `${grain} from`, ...(grain === 'day' ? [] : ['days recorded']),
        'score', 'japa rounds', 'wake', 'bed', 'minutes given', 'bloops', ...cols.map((a) => `${a.name} minutes`),
      ].join(' | ')
      return {
        period: `${w.now.from} to ${w.now.to}`,
        every: grain,
        note: `${grain === 'day' ? 'One line per day.' : 'Figures are per day, averaged over every day in the line; a day with nothing recorded counts as zero. Rounds are averaged, and wake and bed are the middle time, over days that have them. Bloops are a count.'} "-" means nothing recorded.${rows.at(-1)?.isToday ? ` Today (${formatDay(r.today)}) is in the last line and is not over.` : ''}`,
        table: [head, ...lines],
      }
    },
  }),
]
