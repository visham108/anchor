/**
 * One entry point for a dropped file.
 *
 * The screen asks "what is this and what would it do?", gets an answer it can
 * show, and only then writes anything. Detection is by content, never by file
 * name: an export renamed `data.txt` is still an export, and a file called
 * `sadhana.csv` that holds something else should say so rather than be read
 * wrongly.
 */

import { planMerge, type MergePlan } from './merge'
import { importAnchorBackup, looksLikeAnchorBackup, type AnchorImportResult } from './anchor'
import { headerOf, importSadhanaCsv, looksLikeSadhanaCsv } from './sadhana'
import { importTimeboxJson, looksLikeTimeboxJson, type TimeboxImportResult } from './timebox'
import type { Snapshot } from '../backends/types'
import type { Activity, Day } from '../types'

export type SourceKind = 'anchor' | 'sadhana' | 'timebox'

export const SOURCE_NAMES: Record<SourceKind, string> = {
  anchor: 'an Anchor backup',
  sadhana: 'a Sādhana tracker export',
  timebox: 'a Daily Timebox export',
}

/** What a file would do, worked out without touching what is stored. */
export interface ImportPreview {
  kind: SourceKind
  fileName: string
  /** Days read out of the file, before any merge. */
  read: number
  /** Rows or entries the reader could not use, with its reason. */
  skipped: Array<{ what: string; reason: string }>
  /** A backup replaces; the two app exports merge. */
  mode: 'replace' | 'merge'
  /** Set when mode is 'merge'. */
  plan?: MergePlan
  /** Set when mode is 'replace'. */
  snapshot?: Snapshot
  /** Boxes the file carried, when it carried any. */
  activities?: Activity[]
  /** One line a person can read before deciding. */
  summary: string
  /** Days the file left untyped that the calendar marks as Ekādaśī, and so come in as Ekādaśī. */
  ekadasiFromCalendar?: number
  /** Settings the file carried (a Daily Timebox export), offered but never taken unasked. */
  settings?: TimeboxImportResult['settings']
}

export interface PreviewOptions {
  /** The calendar's Ekādaśīs, for files that do not say which days were Ekādaśī. */
  isEkadasi?: (date: string) => boolean
}

/**
 * Anchor's own spreadsheets, known by their header. They are for reading in a
 * spreadsheet, not for bringing back: they leave out what a restore needs.
 */
export function isAnchorSpreadsheet(text: string): boolean {
  const head = headerOf(text).join(',')
  return head.startsWith('date,day_type,non_work,gym_rest,')
    || head === 'at,date,title,body,tags,mood,pinned'
    || head === 'position,id,name,description,category,min_work,min_off,enabled'
}

export function detect(text: string): SourceKind | null {
  if (isAnchorSpreadsheet(text)) return null
  if (looksLikeAnchorBackup(text)) return 'anchor'
  if (looksLikeTimeboxJson(text)) return 'timebox'
  if (looksLikeSadhanaCsv(text)) return 'sadhana'
  return null
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

function mergeSummary(plan: MergePlan): string {
  const parts = [`adds ${plural(plan.added.length, 'day')}`, `updates ${plural(plan.updated.length, 'day')}`]
  if (plan.unchanged.length) parts.push(`leaves ${plural(plan.unchanged.length, 'day')} as they are`)
  parts.push(plan.conflicts.length
    ? `and asks about ${plural(plan.conflicts.length, 'disagreement')}`
    : 'and finds nothing to disagree about')
  return parts.join(', ')
}

function backupSummary(result: AnchorImportResult): string {
  const days = Object.keys(result.snapshot.days).length
  const notes = result.snapshot.journal.length
  return `replaces everything held now with ${plural(days, 'day')} and ${plural(notes, 'note')}`
}

/**
 * Reads a file and says what importing it would do. Throws only when the file
 * cannot be read at all; a file that is simply unrecognised comes back null so
 * the screen can say so in its own words.
 */
export function previewImport(
  fileName: string,
  text: string,
  existing: Record<string, Day>,
  opts: PreviewOptions = {},
): ImportPreview | null {
  const kind = detect(text)
  if (!kind) return null

  if (kind === 'anchor') {
    const result = importAnchorBackup(text)
    return {
      kind,
      fileName,
      read: Object.keys(result.snapshot.days).length,
      skipped: result.skipped,
      mode: 'replace',
      snapshot: result.snapshot,
      activities: result.snapshot.activities,
      summary: backupSummary(result),
    }
  }

  if (kind === 'timebox') {
    const result = importTimeboxJson(text)
    const plan = planMerge(existing, result.days)
    return {
      kind,
      fileName,
      read: result.days.length,
      skipped: result.skipped.map((s) => ({ what: s.key, reason: s.reason })),
      mode: 'merge',
      plan,
      activities: result.activities ?? undefined,
      settings: result.settings,
      summary: mergeSummary(plan),
    }
  }

  const result = importSadhanaCsv(text)
  // The tracker never wrote down which days were Ekādaśī, so the calendar does.
  let marked = 0
  const days = result.days.map((d) => {
    if (d.type === 'ek' || !opts.isEkadasi?.(d.date)) return d
    marked++
    return { ...d, type: 'ek' as const }
  })
  const plan = planMerge(existing, days)
  return {
    kind,
    fileName,
    read: result.days.length,
    skipped: result.skipped.map((s) => ({ what: `row ${s.row}`, reason: s.reason })),
    mode: 'merge',
    plan,
    summary: mergeSummary(plan),
    ekadasiFromCalendar: marked,
  }
}
