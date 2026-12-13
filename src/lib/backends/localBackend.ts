import type { Activity, Config, Day, JournalEntry } from '../types'
import { DEFAULT_ACTIVITIES, DEFAULT_CONFIG, readProgram } from '../types'
import { blankDay } from '../day'
import { isDayKey } from '../date'
import type { Backend, PhotoBlob, Snapshot } from './types'
import { openDb, idbAll, idbGet, idbPut, idbDelete, idbKeys, idbPutMany, idbReplace } from './idb'

const THUMB = ':thumb'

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

    const notes = (journal ?? []).filter((e) => e && typeof e.id === 'string')
    // Pictures whose note is gone go too, here, where no undo can still want
    // them: deleting a note keeps its pictures until the app is next opened.
    await this.prunePhotos(notes).catch(() => undefined)
    return {
      config: { ...DEFAULT_CONFIG, ...(config ?? {}) },
      activities: activities?.length ? activities : DEFAULT_ACTIVITIES.map((a) => ({ ...a })),
      days: byDate,
      journal: notes,
    }
  }

  /** The note as stored here, if it is. */
  async entry(id: string): Promise<JournalEntry | undefined> {
    return idbGet<JournalEntry>(await this.open(), 'journal', id)
  }

  /** Every note as stored here. */
  async entries(): Promise<JournalEntry[]> {
    return idbAll<JournalEntry>(await this.open(), 'journal')
  }

  /** Lets go of pictures no note refers to any more. */
  async prunePhotos(notes: JournalEntry[]): Promise<void> {
    const db = await this.open()
    const held = new Set(notes.flatMap((e) => (e.photos ?? []).map((p) => p.id)))
    for (const key of await idbKeys(db, 'photos')) {
      const id = key.endsWith(THUMB) ? key.slice(0, -THUMB.length) : key
      if (!held.has(id)) await idbDelete(db, 'photos', key)
    }
  }

  async savePhotos(photos: PhotoBlob[]): Promise<void> {
    await idbPutMany(await this.open(), 'photos', photos.map((p) => [p.id, p.blob]))
  }

  async photo(id: string): Promise<Blob | null> {
    return (await idbGet<Blob>(await this.open(), 'photos', id)) ?? null
  }

  async savedThumb(id: string): Promise<Blob | null> {
    return (await idbGet<Blob>(await this.open(), 'photos', id + THUMB)) ?? null
  }

  async saveThumb(id: string, blob: Blob): Promise<void> {
    await idbPut(await this.open(), 'photos', id + THUMB, blob)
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
