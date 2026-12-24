import type { Day, MorningProgram } from '../types'
import { blankDay, isTracked } from '../day'

/**
 * Merges imported days into what is already held.
 *
 * The rule, chosen because the two source apps were found to agree to the
 * minute on every overlapping date: a real value beats a zero or an absent
 * one, and where both sides hold different real values the import stops and
 * asks rather than quietly picking a winner.
 */

export interface FieldConflict {
  date: string
  field: string
  mine: string
  theirs: string
}

export interface MergePlan {
  /** Dates that do not exist yet. */
  added: Day[]
  /** Dates that exist and would gain something. */
  updated: Day[]
  /** Dates that exist and would not change. */
  unchanged: string[]
  conflicts: FieldConflict[]
}

function pickNumber(mine: number | null, theirs: number | null): number | null {
  if (theirs == null || theirs === 0) return mine
  if (mine == null || mine === 0) return theirs
  return mine === theirs ? mine : null // null signals a conflict to the caller
}

function pickString(mine: string | null, theirs: string | null): string | null | 'conflict' {
  if (!theirs) return mine
  if (!mine) return theirs
  return mine === theirs ? mine : 'conflict'
}

/** Attendance cannot disagree: being there in either record means being there. */
function pickSection(mine: boolean, theirs: boolean): boolean {
  return mine || theirs
}

/** How the day type is settled when the two sides differ. */
export interface MergeRules {
  /**
   * 'ekadasi-wins' (imports): a file that marks Ekādaśī is believed over one
   * that cannot record a day type at all.
   * 'keep-mine' (carrying device days into an account): the account's type
   * stands on any day it has recorded; a difference is reported, not applied.
   */
  dayType: 'ekadasi-wins' | 'keep-mine'
}

/** Merges one day. Conflicts are collected rather than resolved. */
export function mergeDay(
  mine: Day,
  theirs: Day,
  rules: MergeRules = { dayType: 'ekadasi-wins' },
): { day: Day; conflicts: FieldConflict[] } {
  const conflicts: FieldConflict[] = []
  const out: Day = { ...mine, log: { ...mine.log } }

  for (const [id, secs] of Object.entries(theirs.log)) {
    const a = mine.log[id] ?? 0
    const b = secs ?? 0
    if (b === 0) continue
    if (a === 0) {
      out.log[id] = b
      continue
    }
    // Both logged. Allow a minute of rounding slack before calling it a clash.
    if (Math.abs(Math.round(a / 60) - Math.round(b / 60)) > 1) {
      conflicts.push({ date: mine.date, field: id, mine: `${Math.round(a / 60)}m`, theirs: `${Math.round(b / 60)}m` })
    }
  }

  const wake = pickString(mine.wakeAt, theirs.wakeAt)
  if (wake === 'conflict') conflicts.push({ date: mine.date, field: 'wake time', mine: mine.wakeAt!, theirs: theirs.wakeAt! })
  else out.wakeAt = wake

  const sleep = pickString(mine.sleepAt, theirs.sleepAt)
  if (sleep === 'conflict') conflicts.push({ date: mine.date, field: 'sleep time', mine: mine.sleepAt!, theirs: theirs.sleepAt! })
  else out.sleepAt = sleep

  const rounds = pickNumber(mine.japaRounds, theirs.japaRounds)
  if (rounds == null && mine.japaRounds && theirs.japaRounds) {
    conflicts.push({ date: mine.date, field: 'japa rounds', mine: String(mine.japaRounds), theirs: String(theirs.japaRounds) })
  } else {
    out.japaRounds = rounds
  }

  const program: MorningProgram = {
    mangala: pickSection(mine.morningProgram.mangala, theirs.morningProgram.mangala),
    japaSession: pickSection(mine.morningProgram.japaSession, theirs.morningProgram.japaSession),
    guruPuja: pickSection(mine.morningProgram.guruPuja, theirs.morningProgram.guruPuja),
    bhagavatam: pickSection(mine.morningProgram.bhagavatam, theirs.morningProgram.bhagavatam),
    minutes: mine.morningProgram.minutes,
  }
  const programTime = pickNumber(mine.morningProgram.minutes, theirs.morningProgram.minutes)
  if (programTime == null && mine.morningProgram.minutes && theirs.morningProgram.minutes) {
    conflicts.push({
      date: mine.date,
      field: 'morning program minutes',
      mine: String(mine.morningProgram.minutes),
      theirs: String(theirs.morningProgram.minutes),
    })
  } else {
    program.minutes = programTime
  }
  out.morningProgram = program

  out.blooped = mine.blooped || theirs.blooped
  out.bloopNote = mine.bloopNote || theirs.bloopNote
  if (rules.dayType === 'ekadasi-wins') {
    if (theirs.type === 'ek') out.type = 'ek'
  } else if (!isTracked(mine)) {
    out.type = theirs.type
  } else if (theirs.type !== mine.type) {
    // A day marked regular on purpose stays regular, and the other way round.
    conflicts.push({
      date: mine.date,
      field: 'day type',
      mine: mine.type === 'ek' ? 'Ekādaśī' : 'regular',
      theirs: theirs.type === 'ek' ? 'Ekādaśī' : 'regular',
    })
  }
  if (mine.off == null && theirs.off != null) out.off = theirs.off
  out.gymOff = mine.gymOff || theirs.gymOff
  // Parallel marks come with the minutes they describe: kept where this day has none for the box.
  const mineParallel = mine.parallel ?? {}
  const theirParallel = theirs.parallel ?? {}
  if (Object.keys(theirParallel).length) out.parallel = { ...theirParallel, ...mineParallel }
  // A lock on either copy holds.
  if (theirs.locked) out.locked = true
  // So does the mark that everything is in.
  if (theirs.entered) out.entered = true
  if (theirs.legacyScores) out.legacyScores = { ...(mine.legacyScores ?? {}), ...theirs.legacyScores }

  return { day: out, conflicts }
}

function sameDay(a: Day, b: Day): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Builds the plan shown for approval before anything is written. */
export function planMerge(existing: Record<string, Day>, incoming: Day[], rules?: MergeRules): MergePlan {
  const added: Day[] = []
  const updated: Day[] = []
  const unchanged: string[] = []
  const conflicts: FieldConflict[] = []

  // Several sources can land on the same date in one import.
  const staged = new Map<string, Day>()

  for (const inc of incoming) {
    const base = staged.get(inc.date) ?? existing[inc.date]
    if (!base) {
      staged.set(inc.date, inc)
      continue
    }
    const { day, conflicts: c } = mergeDay(base, inc, rules)
    conflicts.push(...c)
    staged.set(inc.date, day)
  }

  for (const [date, day] of staged) {
    const before = existing[date]
    if (!before) added.push(day)
    else if (sameDay(before, day)) unchanged.push(date)
    else updated.push(day)
  }

  added.sort((a, b) => a.date.localeCompare(b.date))
  updated.sort((a, b) => a.date.localeCompare(b.date))
  unchanged.sort()

  return { added, updated, unchanged, conflicts }
}

/** Writes an approved plan over what is already held. */
export function applyPlan(existing: Record<string, Day>, plan: MergePlan): Record<string, Day> {
  const out = { ...existing }
  for (const day of [...plan.added, ...plan.updated]) out[day.date] = day
  return out
}

export { blankDay }
