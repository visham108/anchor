import type { Day, MorningProgram } from '../types'
import { blankDay } from '../day'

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

/** Merges one day. Conflicts are collected rather than resolved. */
export function mergeDay(mine: Day, theirs: Day): { day: Day; conflicts: FieldConflict[] } {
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
  if (theirs.type === 'ek') out.type = 'ek'
  if (mine.off == null && theirs.off != null) out.off = theirs.off
  out.gymOff = mine.gymOff || theirs.gymOff
  if (theirs.legacyScores) out.legacyScores = { ...(mine.legacyScores ?? {}), ...theirs.legacyScores }

  return { day: out, conflicts }
}

function sameDay(a: Day, b: Day): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Builds the plan shown for approval before anything is written. */
export function planMerge(existing: Record<string, Day>, incoming: Day[]): MergePlan {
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
    const { day, conflicts: c } = mergeDay(base, inc)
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

/** Summary line for the preview. */
export function describePlan(plan: MergePlan): string {
  const bits = [
    `${plan.added.length} ${plan.added.length === 1 ? 'day' : 'days'} added`,
    `${plan.updated.length} updated`,
    `${plan.unchanged.length} unchanged`,
  ]
  if (plan.conflicts.length) bits.push(`${plan.conflicts.length} to resolve`)
  return bits.join(' · ')
}

export { blankDay }
