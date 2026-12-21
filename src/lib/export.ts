/**
 * Taking the data out.
 *
 * Two shapes, for two different jobs. The backup is everything Anchor holds,
 * versioned, and reads back into a fresh install without duplicating a thing —
 * it is the file to keep. The CSVs are for looking at the record somewhere
 * else, a spreadsheet or another tool, and they are lossy on purpose: one row
 * per day, with the shape a reader expects rather than the shape we store.
 */

import { toCsv } from './import/csv'
import { hm, toKey } from './date'
import type { Snapshot } from './backends/types'
import type { Day, JournalEntry, MorningProgram } from './types'

/** Bumped only when the file's shape changes in a way a reader must know. */
export const BACKUP_VERSION = 1

export interface Backup {
  app: 'anchor'
  version: number
  /** When the file was written, ISO. */
  at: string
  snapshot: Snapshot
}

export function buildBackup(snapshot: Snapshot, at = new Date()): Backup {
  return { app: 'anchor', version: BACKUP_VERSION, at: at.toISOString(), snapshot }
}

/** A file name that sorts by date and says what it holds. */
export function backupName(at = new Date()): string {
  // The local date: at 01:00 in India the UTC date is still yesterday.
  return `anchor-backup-${toKey(at)}.json`
}

function section(v: boolean): string {
  return v ? 'yes' : ''
}

function programOf(p: MorningProgram): Array<string | number> {
  return [section(p.mangala), section(p.japaSession), section(p.guruPuja), section(p.bhagavatam), p.minutes ?? '']
}

/**
 * One row per day, one column per box, minutes not seconds — because a reader
 * opening this in a spreadsheet wants to add the column up, and nobody adds up
 * seconds.
 */
export function daysCsv(snapshot: Snapshot): string {
  const boxes = [...snapshot.activities].sort((a, b) => a.position - b.position)
  const header = [
    'date', 'day_type', 'non_work', 'gym_rest',
    ...boxes.map((a) => `${a.id}_minutes`),
    'wake_at', 'sleep_at', 'japa_rounds',
    'mangala', 'japa_session', 'guru_puja', 'bhagavatam', 'program_minutes',
    'blooped', 'bloop_note', 'in_parallel',
  ]
  const rows = Object.values(snapshot.days)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => [
      d.date,
      d.type === 'ek' ? 'ekadasi' : 'regular',
      d.off == null ? '' : d.off ? 'yes' : 'no',
      d.gymOff ? 'yes' : 'no',
      ...boxes.map((a) => Math.round((d.log[a.id] ?? 0) / 60)),
      d.wakeAt ?? '',
      d.sleepAt ?? '',
      d.japaRounds ?? '',
      ...programOf(d.morningProgram),
      d.blooped ? 'yes' : 'no',
      d.bloopNote,
      // Which boxes were done alongside another, and how much: "hear: all; gym: 20".
      Object.entries(d.parallel ?? {}).map(([id, v]) => `${id}: ${v === 'all' ? 'all' : Math.round(v / 60)}`).join('; '),
    ])
  return toCsv(header, rows)
}

/** The journal, one row an entry, tags space-separated as they are written. */
export function journalCsv(entries: JournalEntry[]): string {
  const rows = [...entries]
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((e) => [e.at, e.date, e.title, e.body, e.tags.map((t) => `#${t}`).join(' '), e.mood ?? '', e.pinned ? 'yes' : 'no'])
  return toCsv(['at', 'date', 'title', 'body', 'tags', 'mood', 'pinned'], rows)
}

/** The boxes themselves, so a reader can see what each minimum was. */
export function activitiesCsv(snapshot: Snapshot): string {
  const rows = [...snapshot.activities]
    .sort((a, b) => a.position - b.position)
    .map((a) => [a.position, a.id, a.name, a.description, a.category, a.minWork, a.minOff, a.enabled ? 'yes' : 'no'])
  return toCsv(['position', 'id', 'name', 'description', 'category', 'min_work', 'min_off', 'enabled'], rows)
}

export interface ExportFile {
  name: string
  type: string
  text: string
}

/**
 * The byte-order mark tells Excel the file is UTF-8; without it Excel reads
 * "Śloka" as "Åšloka". Anchor's own reader strips it.
 */
const BOM = '\uFEFF'
const CSV = 'text/csv;charset=utf-8'

export function exportFiles(snapshot: Snapshot, at = new Date()): ExportFile[] {
  const stamp = toKey(at)
  return [
    { name: backupName(at), type: 'application/json', text: JSON.stringify(buildBackup(snapshot, at), null, 2) },
    { name: `anchor-days-${stamp}.csv`, type: CSV, text: BOM + daysCsv(snapshot) },
    { name: `anchor-journal-${stamp}.csv`, type: CSV, text: BOM + journalCsv(snapshot.journal) },
    { name: `anchor-boxes-${stamp}.csv`, type: CSV, text: BOM + activitiesCsv(snapshot) },
  ]
}

/** What the export holds, for the line above the button. */
export function describeExport(snapshot: Snapshot): string {
  const days = Object.keys(snapshot.days).length
  const notes = snapshot.journal.length
  const minutes = Object.values(snapshot.days)
    .reduce((sum, d: Day) => sum + Object.values(d.log).reduce((s, v) => s + (v ?? 0), 0), 0) / 60
  const parts = [
    `${days} ${days === 1 ? 'day' : 'days'}`,
    `${notes} ${notes === 1 ? 'note' : 'notes'}`,
    `${hm(minutes)} logged`,
  ]
  return parts.join(' · ')
}
