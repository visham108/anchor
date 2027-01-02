import { z } from 'zod'
import { CATEGORIES } from '../lib/types'
import { addDays, formatDay, hm, isDayKey, isTime } from '../lib/date'
import {
  BOX_MAX_MINUTES, JAPA_ID, givenMinutes, isLocked, isOffDay, isTracked, japaRoundTarget, minutesReader, target,
  withJapaMinutes, withJapaRounds, withMinutes, withParallel, withProgram,
} from '../lib/day'
import { bloopStatus, clockOf, kpis, lastBloopSaid, overview } from '../lib/home'
import { sadhanaSeries } from '../lib/insights/sadhana'
import { boxLedgers, extraWord, todaysExtras } from '../lib/insights/catchup'
import { resolveRange, type Range } from '../lib/insights/range'
import { scoreDay } from '../lib/sadhana/scoring'
import { dayGiven, immersionParts } from '../lib/sadhana/immersion'
import { extractTags, normalTag } from '../lib/journal'
import { LIMITS, isUuid, safeTags } from '../lib/limits'
import { unmarkedDays } from '../lib/entered'
import { Refused, type Access, type RecordView } from './record'
import { APP, Say, boxOf, changeDay, dateArg, dateOf, may, noteOut, round, tool, unlockArg, weekdayOf, windowOf, type Ctx, type Tool } from './kit'
import { INSIGHT_TOOLS } from './insights'
import { CHANGE_TOOLS } from './changes'

/**
 * What an AI can ask of Anchor and do in it.
 *
 * Written for any model, small ones included: plain names, flat inputs with no
 * either-or shapes, and answers that carry both the number and its unit. Every
 * figure comes from the functions the app itself draws with, so an AI and the
 * app never disagree.
 */

/** One day, with everything the app shows of it. */
export function describeDay(r: RecordView, date: string, access: Access) {
  const day = r.dayFor(date)
  const live = r.activities.filter((a) => a.enabled)
  const get = minutesReader(live, day)
  const parts = immersionParts(day, r.config, get, live)
  const boxes = live.map((a) => {
    const given = givenMinutes(a, day, r.config)
    const minimum = target(a, day, r.config)
    return { box: a.name, category: CATEGORIES[a.category], given_minutes: given, minimum_minutes: minimum, met: minimum ? given >= minimum : null }
  })
  const recorded = isTracked(day)
  const score = recorded ? scoreDay(day, r.config, get).overall : null
  const p = day.morningProgram
  return {
    date,
    weekday: weekdayOf(date),
    is_today: date === r.today,
    recorded,
    marked_as_entered: day.entered === true,
    locked: isLocked(day, r.today),
    ekadasi: day.type === 'ek',
    work_day: !isOffDay(day, r.config),
    sadhana_score_out_of_100: score == null ? null : Math.round(score),
    time_given: hm(dayGiven(live, day, r.config).given),
    minimums_met: `${boxes.filter((b) => b.met).length} of ${boxes.filter((b) => b.met != null).length}`,
    japa_rounds: day.japaRounds,
    japa_rounds_target: japaRoundTarget(day, r.config),
    wake_time: day.wakeAt,
    bed_time: day.sleepAt,
    morning_program: { mangala_arati: p.mangala, japa_session: p.japaSession, guru_puja: p.guruPuja, bhagavatam_class: p.bhagavatam, minutes: p.minutes },
    gym_rest_day: day.gymOff,
    bloop: day.blooped,
    ...(access.read_journal && day.bloopNote ? { bloop_note: day.bloopNote } : {}),
    ...(parts.overlap ? { done_in_parallel: hm(parts.overlap) } : {}),
    boxes,
    link: `${APP}#/day/${date}`,
  }
}

function bloops(r: RecordView) {
  const s = bloopStatus(r.dayFor, r.today)
  if (!s) return null
  return s.blooping
    ? { status: 'in a run of bloops', bloops_in_a_row: s.days, said: lastBloopSaid(s, r.today), last_bloop: s.last }
    : { status: 'clear', days_since_last_bloop: s.days, said: lastBloopSaid(s, r.today), last_bloop: s.last }
}

export const TOOLS: Tool[] = [
  tool({
    name: 'get_day',
    title: 'Look at one day',
    description: 'Everything recorded for one day: minutes in each box against its minimum, japa rounds, wake and bed times, morning program, sādhana score, bloop, and whether the day is marked as entered. Use for "how is today going" or "what did I do on Tuesday".',
    needs: 'see_figures',
    writes: false,
    input: { date: dateArg },
    run: async ({ date }, ctx) => {
      const r = await ctx.record()
      return describeDay(r, dateOf(date, r.today), ctx.access)
    },
  }),
  tool({
    name: 'get_summary',
    title: 'Sum up a stretch of days',
    description: 'Averages and totals over a stretch of days, compared with the same number of days before it: score, japa, waking, sleep, sādhana, time given, and each box per day. Today is left out because it is not over. Give days (7, 30 or 90 match the app), or from and to.',
    needs: 'see_figures',
    writes: false,
    input: {
      days: z.number().int().min(1).max(400).optional().describe('How many days back from today. 7 when nothing is given.'),
      from: z.string().optional().describe('First date, YYYY-MM-DD. Use with to, in place of days.'),
      to: z.string().optional().describe('Last date, YYYY-MM-DD.'),
    },
    run: async ({ days, from, to }, ctx) => {
      const r = await ctx.record()
      const w = windowOf(days, from, to, r.today)
      const series = (x: Range) => sadhanaSeries(r.activities, r.dayFor, r.config, x, r.today)
      const k = kpis(series(w.now), series(w.before), r.dayFor, r.config, r.today)
      const o = overview(r.activities, r.days, r.dayFor, r.config, w, r.today)
      const box = (b: NonNullable<typeof o>['routine'][number]) => ({
        box: b.activity.name, minutes_per_day: round(b.perDay), before: b.before == null ? null : round(b.before),
        minimum_minutes: round(b.minimum), days_minimum_met: `${b.metDays} of ${b.askedDays}`,
      })
      const last = w.now.to === r.today ? addDays(r.today, -1) : w.now.to
      return {
        period: `${w.now.from} to ${last}`,
        days_counted: k.days,
        days_recorded: k.loggedDays,
        note: 'Averages count every past day in the period; a day with nothing recorded counts as nothing done. "before" is the same number of days just before.',
        sadhana_score: { average_out_of_100: k.score.value == null ? null : round(k.score.value), before: k.score.before == null ? null : round(k.score.before) },
        japa: { days_target_met: k.japa.value, before: k.japa.before, days_in_a_row_now: k.japa.runNow },
        wake_time: { middle: k.wake.value == null ? null : clockOf(k.wake.value), before: k.wake.before == null ? null : clockOf(k.wake.before) },
        night_sleep: o ? { middle_night: o.sleep == null ? null : hm(o.sleep), before: o.sleepBefore == null ? null : hm(o.sleepBefore) } : null,
        sadhana_per_day: { time: k.sadhana.value == null ? null : hm(k.sadhana.value), before: k.sadhana.before == null ? null : hm(k.sadhana.before) },
        time_given_per_day: o ? { time: hm(o.perDay), before: o.before == null ? null : hm(o.before) } : null,
        categories: o?.categories.map((c) => ({ category: c.name, minutes_per_day: round(c.perDay), before: c.before == null ? null : round(c.before) })) ?? [],
        boxes: o ? [...o.sadhana, ...o.routine].map(box) : [],
        bloops: { in_period: k.bloops.inWindow, before: k.bloops.before, now: bloops(r) },
      }
    },
  }),
  tool({
    name: 'get_catch_up',
    title: 'See what is falling behind',
    description: 'Which boxes are behind their minimums and by how much, how many days in a row each has been missed, what today could make up, and where the bloops stand. Use for "what am I behind on" or "what should I focus on".',
    needs: 'see_figures',
    writes: false,
    input: { days: z.number().int().min(1).max(400).optional().describe('Look back over 7, 30 or 90 days. 7 when left out.') },
    run: async ({ days }, ctx) => {
      const r = await ctx.record()
      const n = days == null ? '7' : days <= 7 ? '7' : days <= 30 ? '30' : '90'
      const range = resolveRange(n, r.today)
      return {
        period: `the ${n} days before today (${r.today})`,
        note: 'Boxes the person has never used are left out.',
        bloops: bloops(r),
        boxes: boxLedgers(r.activities, r.days, r.dayFor, r.config, range, r.today).map((l) => ({
          box: l.activity.name,
          behind_by: l.short ? hm(l.short) : 'nothing',
          given: hm(l.given),
          asked: hm(l.asked),
          percent_of_asked: l.share == null ? null : round(l.share),
          missed_days_in_a_row_now: l.missedInARow,
          days_minimum_met: `${l.metDays} of ${l.askedDays}`,
        })),
        extra_for_today: todaysExtras(r.activities, r.days, r.dayFor, r.config, r.today)
          .map((x) => `${x.activity.name}: ${extraWord(x.activity.id, x.extra, r.config.minutesPerRound)} on top of its minimum`),
      }
    },
  }),
  tool({
    name: 'get_unmarked_days',
    title: 'Find days not marked as entered',
    description: 'Past days the person has not yet marked as fully entered, oldest first, and whether anything was recorded on each. Use to remind them what is left to fill in.',
    needs: 'see_figures',
    writes: false,
    input: {},
    run: async (_a, ctx) => {
      const r = await ctx.record()
      const list = unmarkedDays(r.days, r.today)
      return {
        count: list.length,
        days: list.slice(-60).map((date) => ({ date, weekday: weekdayOf(date), anything_recorded: isTracked(r.days[date]), link: `${APP}#/day/${date}` })),
        ...(list.length > 60 ? { note: 'Only the latest 60 are listed.' } : {}),
      }
    },
  }),
  tool({
    name: 'list_boxes',
    title: 'List the time boxes',
    description: 'The boxes time is logged to, in order, with their categories and daily minimums on work days and other days. Boxes that are switched off come separately.',
    needs: 'see_figures',
    writes: false,
    input: {},
    run: async (_a, ctx) => {
      const r = await ctx.record()
      return {
        japa: { minutes_per_round: r.config.minutesPerRound, rounds_target: r.config.japaRoundsTarget, rounds_target_on_ekadasi: r.config.japaEkadasiRounds },
        switched_off: r.activities.filter((a) => !a.enabled).map((a) => a.name),
        boxes: r.activities.filter((a) => a.enabled).map((a) => ({
          box: a.name, about: a.description, category: CATEGORIES[a.category],
          ...(a.id === JAPA_ID ? { minimum: 'the rounds target' } : { minimum_minutes_work_day: a.minWork, minimum_minutes_other_day: a.minOff }),
        })),
      }
    },
  }),
  tool({
    name: 'log_time',
    title: 'Log time in a box',
    description: 'Adds minutes to a box for a day, or sets its total. To empty a box, set its total to 0. Adding is the default: "I read for 20 minutes" adds 20. For japa counted in rounds, use record_day instead.',
    needs: 'can_log',
    writes: true,
    input: {
      box: z.string().describe('The box, by name: for example "Reading", "Fitness and yoga" or "Professional work".'),
      minutes: z.number().min(0).max(BOX_MAX_MINUTES).describe('Minutes, as a number. One and a half hours is 90.'),
      set_total: z.boolean().optional().describe('True to make this the day\'s total for the box instead of adding to it.'),
      date: dateArg,
      change_locked_day: unlockArg,
    },
    run: async ({ box, minutes, set_total, date, change_locked_day }, ctx) => {
      let name = ''
      let japa = false
      const done = await changeDay(ctx, date, { unlock: change_locked_day }, (day, r) => {
        const a = boxOf(box, r.activities)
        name = a.name
        japa = a.id === JAPA_ID
        const total = (set_total ? 0 : (day.log[a.id] ?? 0) / 60) + minutes
        if (total > BOX_MAX_MINUTES) throw new Say(`${a.name} would come to ${hm(total)}; a box holds at most ${hm(BOX_MAX_MINUTES)} a day. Nothing was changed.`)
        return japa ? withJapaMinutes(day, total, r.config) : withMinutes(day, a.id, total)
      })
      const a = boxOf(box, done.r.activities)
      return {
        ...done.saved, date: done.date, box: name,
        was_minutes: givenMinutes(a, done.before, done.r.config),
        now_minutes: givenMinutes(a, done.after, done.r.config),
        minimum_minutes: target(a, done.after, done.r.config),
        ...(japa ? { japa_rounds: done.after.japaRounds, note: 'Japa is kept in whole rounds, so the time was brought to the nearest round.' } : {}),
      }
    },
  }),
  tool({
    name: 'record_day',
    title: 'Record rounds, sleep, the morning program and what kind of day it was',
    description: 'Sets the parts of a day that are not box minutes. Give only what the person told you; everything left out stays as it is. Japa rounds are the day\'s total, not an addition.',
    needs: 'can_log',
    writes: true,
    idempotent: true,
    input: {
      date: dateArg,
      japa_rounds: z.number().int().min(0).max(LIMITS.rounds).optional().describe('Total rounds chanted that day.'),
      wake_time: z.string().optional().describe('When they woke that morning, 24-hour HH:MM, such as 03:45.'),
      bed_time: z.string().optional().describe('When they went to bed at the end of that day, 24-hour HH:MM. "Last night" belongs to yesterday\'s date, even past midnight.'),
      mangala_arati: z.boolean().optional().describe('Attended Maṅgala Ārati. This also fills the Ārati box.'),
      japa_session: z.boolean().optional().describe('Attended the japa session.'),
      guru_puja: z.boolean().optional().describe('Attended Guru Pūjā.'),
      bhagavatam_class: z.boolean().optional().describe('Attended Śrīmad Bhāgavatam class.'),
      gym_rest_day: z.boolean().optional().describe('True when fitness and yoga are not asked for that day.'),
      ekadasi: z.boolean().optional().describe('Whether the day is Ekādaśī, which asks for more rounds. Anchor sets this from the calendar; give it only to correct that.'),
      work_day: z.boolean().optional().describe('True for a work day, false for a non-work day, which has other minimums. The weekday decides when this was never set.'),
      bloop: z.boolean().optional().describe('Whether there was a bloop (a slip). Set only when the person says so.'),
      bloop_note: z.string().max(LIMITS.body).optional().describe('What they want written about the bloop. It replaces what is there.'),
      clear: z.array(z.enum(['japa_rounds', 'wake_time', 'bed_time', 'work_day', 'bloop_note'])).optional()
        .describe('Things to put back to "not recorded", when something was entered by mistake.'),
      change_locked_day: unlockArg,
    },
    run: async (a, ctx) => {
      for (const [k, v] of [['wake_time', a.wake_time], ['bed_time', a.bed_time]] as const) {
        if (v != null && !isTime(v)) throw new Say(`${k} "${v}" is not a time Anchor can read. Use 24-hour HH:MM, such as 03:45 or 21:30.`)
      }
      const parts = [a.mangala_arati, a.japa_session, a.guru_puja, a.bhagavatam_class]
      const clear = new Set(a.clear ?? [])
      const given = [a.japa_rounds, a.wake_time, a.bed_time, a.gym_rest_day, a.ekadasi, a.work_day, a.bloop, a.bloop_note, ...parts].some((v) => v != null)
      if (!given && !clear.size) throw new Say('Nothing to record was given, so nothing was changed.')
      for (const k of clear) if (k !== 'bloop_note' && a[k] != null) throw new Say(`${k} was given and also asked to be cleared. Nothing was changed.`)
      if ((a.bloop_note || clear.has('bloop_note')) && !ctx.access.read_journal) {
        throw new Say('What is written about a bloop is kept with the journal, which this app has not been allowed to read. Nothing was changed.')
      }
      const done = await changeDay(ctx, a.date, { unlock: a.change_locked_day }, (day, r) => {
        let d = day
        if (clear.has('japa_rounds')) d = withJapaRounds(withMinutes(d, JAPA_ID, 0), null, r.config)
        if (clear.has('wake_time')) d = { ...d, wakeAt: null }
        if (clear.has('bed_time')) d = { ...d, sleepAt: null }
        if (clear.has('work_day')) d = { ...d, off: null }
        if (a.ekadasi != null) d = { ...d, type: a.ekadasi ? 'ek' : 'reg' }
        if (a.work_day != null) d = { ...d, off: !a.work_day }
        if (a.japa_rounds != null) d = withJapaRounds(d, a.japa_rounds, r.config)
        if (a.wake_time != null) d = { ...d, wakeAt: a.wake_time }
        if (a.bed_time != null) d = { ...d, sleepAt: a.bed_time }
        if (a.gym_rest_day != null) d = { ...d, gymOff: a.gym_rest_day }
        // Taking a bloop off takes its words with it, as in the app.
        if (a.bloop != null) d = { ...d, blooped: a.bloop, bloopNote: a.bloop ? d.bloopNote : '' }
        if (a.bloop_note != null || clear.has('bloop_note')) d = { ...d, bloopNote: a.bloop_note ?? '' }
        if (parts.some((v) => v != null)) {
          const p = d.morningProgram
          d = withProgram(d, {
            ...p,
            mangala: a.mangala_arati ?? p.mangala, japaSession: a.japa_session ?? p.japaSession,
            guruPuja: a.guru_puja ?? p.guruPuja, bhagavatam: a.bhagavatam_class ?? p.bhagavatam,
          }, r.config)
        }
        return d
      })
      const after: RecordView = { ...done.r, dayFor: (d) => (d === done.date ? done.after : done.r.dayFor(d)) }
      const { boxes: _boxes, ...day } = describeDay(after, done.date, ctx.access)
      return { ...done.saved, day }
    },
  }),
  tool({
    name: 'set_parallel_time',
    title: 'Mark time as done in parallel',
    description: 'Says that time in a box was spent alongside another box, such as hearing while exercising. It still counts for its own box, but only once in the day\'s total.',
    needs: 'can_log',
    writes: true,
    idempotent: true,
    input: {
      box: z.string().describe('The box that was done alongside something else.'),
      minutes: z.number().min(0).max(BOX_MAX_MINUTES).optional().describe('Only when just part of it was shared: how many of its minutes. Leave out for all of it; 0 takes the mark off.'),
      date: dateArg,
      change_locked_day: unlockArg,
    },
    run: async ({ box, minutes, date, change_locked_day }, ctx) => {
      let whole = minutes == null
      const done = await changeDay(ctx, date, { unlock: change_locked_day }, (day, r) => {
        const a = boxOf(box, r.activities)
        const given = givenMinutes(a, day, r.config)
        if (minutes !== 0 && !given) throw new Say(`${a.name} has no time in it that day, so there is nothing to mark. Log the time first.`)
        // Every minute it holds is all of it, and goes on being all of it if the box changes.
        whole = minutes == null || (minutes > 0 && Math.round(minutes) >= given)
        return withParallel(day, a.id, whole ? 'all' : minutes || null)
      })
      const a = boxOf(box, done.r.activities)
      const after: RecordView = { ...done.r, dayFor: (d) => (d === done.date ? done.after : done.r.dayFor(d)) }
      return {
        ...done.saved, date: done.date, box: a.name, minutes_in_box: givenMinutes(a, done.after, done.r.config),
        in_parallel: minutes === 0 ? 'none' : whole ? 'all of it' : `${round(minutes!)} minutes`,
        time_given_that_day: describeDay(after, done.date, ctx.access).time_given,
      }
    },
  }),
  tool({
    name: 'lock_today',
    title: 'Lock or unlock today',
    description: 'Locks today by hand so its record cannot be changed by mistake, or unlocks it. Past days are always locked.',
    needs: 'can_log',
    writes: true,
    idempotent: true,
    input: { locked: z.boolean().optional().describe('False unlocks it. True when left out.') },
    run: async ({ locked }, ctx) => {
      const done = await changeDay(ctx, 'today', { whateverTheLock: true }, (day) => ({ ...day, locked: locked ?? true }))
      return { ...done.saved, date: done.date, locked: locked ?? true }
    },
  }),
  tool({
    name: 'mark_day_entered',
    title: 'Mark a day as entered',
    description: 'Marks that everything for a day is in, or takes the mark off. Only when the person says the day is complete. Works on past days without unlocking them.',
    needs: 'can_log',
    writes: true,
    idempotent: true,
    input: { date: dateArg, entered: z.boolean().optional().describe('False takes the mark off. True when left out.') },
    run: async ({ date, entered }, ctx) => {
      const on = entered ?? true
      const done = await changeDay(ctx, date, { whateverTheLock: true }, (day) => ({ ...day, entered: on }))
      const left = unmarkedDays({ ...done.r.days, [done.date]: done.after }, done.r.today)
      return { ...done.saved, date: done.date, marked_as_entered: on, past_days_still_unmarked: left.slice(-60) }
    },
  }),
  tool({
    name: 'add_journal_note',
    title: 'Add a journal note',
    description: 'Writes a new note in the journal, in the person\'s own words. It leaves every existing note alone.',
    needs: 'can_log',
    writes: true,
    input: {
      text: z.string().min(1).max(LIMITS.body).describe('The note.'),
      title: z.string().max(LIMITS.title).optional().describe('A short title, if they gave one.'),
      date: dateArg,
      tags: z.array(z.string()).max(LIMITS.tags).optional().describe('Tags, without the #.'),
      mood: z.number().int().min(1).max(5).optional().describe('Mood from 1 (low) to 5 (high), only if they said.'),
    },
    run: async ({ text, title, date, tags, mood }, ctx) => {
      const { today } = await ctx.record()
      const on = dateOf(date, today)
      if (on > today) throw new Say(`${on} has not come yet; today is ${today}.`)
      const given = (tags ?? []).map((t) => normalTag(t.trim().replace(/^#/, '').replace(/\s+/g, '-'))).filter(Boolean)
      // The app reads a note's tags from its words, so they are written there too.
      const missing = given.filter((t) => !extractTags(text).includes(t))
      const body = missing.length ? `${text.trimEnd()}\n${missing.map((t) => `#${t}`).join(' ')}` : text
      const id = crypto.randomUUID()
      const undo_id = await ctx.db.addNote({ id, date: on, title: title ?? '', body: body.slice(0, LIMITS.body), tags: safeTags(extractTags(body)), mood: mood ?? null })
      return { saved: true, undo_id, id, date: on, link: `${APP}#/journal/${id}` }
    },
  }),
  tool({
    name: 'search_journal',
    title: 'Search the journal',
    description: 'Finds journal notes by words, dates or tag, newest first. Every word given must appear. Leave all of it out for the latest notes.',
    needs: 'read_journal',
    writes: false,
    input: {
      query: z.string().optional().describe('Words to look for.'),
      from: z.string().optional().describe('First date, YYYY-MM-DD.'),
      to: z.string().optional().describe('Last date, YYYY-MM-DD.'),
      tag: z.string().optional().describe('One tag, without the #.'),
      limit: z.number().int().min(1).max(50).optional().describe('How many at most. 10 when left out.'),
    },
    run: async ({ query, from, to, tag, limit }, ctx) => {
      for (const d of [from, to]) if (d && !isDayKey(d)) throw new Say(`"${d}" is not a date Anchor can read. Use YYYY-MM-DD.`)
      const found = await ctx.db.notes({ query, from, to, tag: tag?.replace(/^#/, ''), limit: limit ?? 10 })
      return { count: found.length, notes: found.map((n) => noteOut(n, false)) }
    },
  }),
  tool({
    name: 'get_journal_note',
    title: 'Read one journal note',
    description: 'The whole text of one note, by the id search_journal gave.',
    needs: 'read_journal',
    writes: false,
    input: { id: z.string().describe('The note\'s id.') },
    run: async ({ id }, ctx) => {
      const [n] = isUuid(id) ? await ctx.db.notes({ id }) : []
      if (!n) throw new Say('There is no note with that id.')
      return noteOut(n, true)
    },
  }),
  ...INSIGHT_TOOLS,
  ...CHANGE_TOOLS,
  // The two below are the pair ChatGPT's research modes look for by name, in
  // the shape they expect. Other apps can use them too.
  tool({
    name: 'search',
    title: 'Search Anchor',
    description: 'Finds days and journal notes. The query can be a date (YYYY-MM-DD), "today", "yesterday", or words to look for in the journal. Returns ids to pass to fetch.',
    needs: null,
    writes: false,
    input: { query: z.string().describe('A date, or words.') },
    run: async ({ query }, ctx) => {
      const results: Array<{ id: string; title: string; url: string }> = []
      if (ctx.access.see_figures) {
        const { today, days } = await ctx.record()
        const q = query.toLowerCase()
        const dates = new Set(q.match(/\d{4}-\d{2}-\d{2}/g)?.filter(isDayKey) ?? [])
        if (/\btoday\b/.test(q)) dates.add(today)
        if (/\byesterday\b/.test(q)) dates.add(addDays(today, -1))
        // Words with no date in them: the last week is the likeliest answer.
        if (!dates.size) for (let i = 0; i < 7; i++) if (days[addDays(today, -i)]) dates.add(addDays(today, -i))
        for (const d of dates) results.push({ id: `day:${d}`, title: `Anchor: ${formatDay(d, { weekday: 'long', month: 'long' })}`, url: `${APP}#/day/${d}` })
      }
      if (ctx.access.read_journal) {
        for (const n of await ctx.db.notes({ query, limit: 10 })) {
          results.push({ id: `note:${n.id}`, title: `Note, ${n.date}: ${n.title || n.body.slice(0, 60)}`, url: `${APP}#/journal/${n.id}` })
        }
      }
      return { results }
    },
  }),
  tool({
    name: 'fetch',
    title: 'Open a search result',
    description: 'The full content of one day or note, by the id search gave.',
    needs: null,
    writes: false,
    input: { id: z.string().describe('An id such as day:2026-12-25.') },
    run: async ({ id }, ctx) => {
      const [kind, key = ''] = id.split(':')
      if (kind === 'day' && isDayKey(key)) {
        const r = await ctx.record()
        const day = describeDay(r, key, ctx.access)
        return { id, title: `Anchor: ${formatDay(key, { weekday: 'long', month: 'long' })}`, text: JSON.stringify(day, null, 1), url: day.link }
      }
      if (kind === 'note' && isUuid(key)) {
        const [n] = await ctx.db.notes({ id: key })
        if (n) return { id, title: n.title || `Note, ${n.date}`, text: n.body, url: `${APP}#/journal/${n.id}`, metadata: { date: n.date } }
      }
      throw new Say('There is nothing with that id.')
    },
  }),
]

/** The tools this connection may use; the rest are not offered at all. */
export function toolsFor(access: Access): Tool[] {
  return TOOLS.filter((t) => may(access, t.needs))
}

/** Runs a tool and says plainly what went wrong when it did. */
export async function runTool(t: Tool, args: unknown, ctx: Ctx): Promise<{ content: [{ type: 'text'; text: string }]; isError?: true }> {
  const said = (text: string, bad = false) => ({ content: [{ type: 'text' as const, text }] as [{ type: 'text'; text: string }], ...(bad ? { isError: true as const } : {}) })
  try {
    return said(JSON.stringify(await t.run(args as never, ctx), null, 1))
  } catch (e) {
    if (e instanceof Say) return said(e.message, true)
    if (e instanceof Refused && e.status === 403) {
      return said('Anchor has not been told to allow this. The person can change what this app may do in Anchor, under Settings, AI apps.', true)
    }
    if (e instanceof Refused && e.status === 409) return said('This was changed somewhere else at the same moment, so nothing was saved. Look at it again, then try again.', true)
    if (e instanceof Refused && e.status === 404) return said('There is nothing with that id. Nothing was changed.', true)
    if (e instanceof Refused) return said('Anchor could not save or read that just now. Nothing was changed.', true)
    throw e
  }
}
