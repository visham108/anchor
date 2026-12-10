import type { Activity, Config, Day, JournalEntry } from '../types'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, readProgram } from '../types'
import { blankDay } from '../day'
import { isDayKey } from '../date'
import type { Backend, Snapshot } from './types'
import { openDb, idbAll, idbGet, idbPut, idbDelete, idbPutMany, idbReplace } from './idb'

/**
 * On-device storage. No account, no network — which is also how the
 * end-to-end tests run the app, so this path stays honest.
 */
export class LocalBackend implements Backend {
  readonly kind = 'local' as const
  /** Opened once; callers at the same moment share the one handle. */
  private db: Promise<IDBDatabase> | null = null

  constructor(private readonly dbName = 'anchor') {}

  describe(): string {
    return 'Saved on this device'
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= openDb(this.dbName).catch((e: unknown) => {
      this.db = null
      throw e
    })
    return this.db
  }

  async load(): Promise<Snapshot> {
    const db = await this.open()
    const [config, activities, days, journal] = await Promise.all([
      idbGet<Config>(db, 'meta', 'config'),
      idbGet<Activity[]>(db, 'meta', 'activities'),
      idbAll<Day>(db, 'days'),
      idbAll<JournalEntry>(db, 'journal'),
    ])

    const byDate: Record<string, Day> = {}
    for (const d of days ?? []) {
      // A day saved before arrival times were dropped still holds one; it reads as attended.
      if (d && isDayKey(d.date)) byDate[d.date] = { ...blankDay(d.date), ...d, morningProgram: readProgram(d.morningProgram) }
    }

    return {
      config: { ...DEFAULT_CONFIG, ...(config ?? {}) },
      activities: activities?.length ? activities : DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days: byDate,
      journal: (journal ?? []).filter((e) => e && typeof e.id === 'string'),
    }
  }

  async saveConfig(config: Config): Promise<void> {
    await idbPut(await this.open(), 'meta', 'config', config)
  }

  async saveActivities(activities: Activity[]): Promise<void> {
    await idbPut(await this.open(), 'meta', 'activities', activities)
  }

  async saveDay(day: Day): Promise<void> {
    await idbPut(await this.open(), 'days', day.date, day)
  }

  async deleteDay(date: string): Promise<void> {
    await idbDelete(await this.open(), 'days', date)
  }

  async saveEntry(entry: JournalEntry): Promise<void> {
    await idbPut(await this.open(), 'journal', entry.id, entry)
  }

  async deleteEntry(id: string): Promise<void> {
    await idbDelete(await this.open(), 'journal', id)
  }

  async saveMany(days: Day[], entries: JournalEntry[]): Promise<void> {
    const db = await this.open()
    await idbPutMany(db, 'days', days.map((d) => [d.date, d]))
    await idbPutMany(db, 'journal', entries.map((e) => [e.id, e]))
  }

  /** The whole record, in one transaction, so a cut-short replace changes nothing. */
  async replaceAll(snapshot: Snapshot): Promise<void> {
    const db = await this.open()
    await idbReplace(db, ['days', 'journal'], [
      ['meta', 'config', snapshot.config],
      ['meta', 'activities', snapshot.activities],
      ...Object.entries(snapshot.days).map(([k, d]): ['days', string, Day] => ['days', k, d]),
      ...snapshot.journal.map((e): ['journal', string, JournalEntry] => ['journal', e.id, e]),
    ])
  }
}
