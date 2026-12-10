import type { Activity, Config, Day, JournalEntry } from '../types'
import type { Refused } from './outbox'

/** Everything Anchor holds. Personal history is small enough to keep in memory. */
export interface Snapshot {
  config: Config
  activities: Activity[]
  days: Record<string, Day>
  journal: JournalEntry[]
}

export function emptySnapshot(config: Config, activities: Activity[]): Snapshot {
  return { config, activities, days: {}, journal: [] }
}

/**
 * Where the data lives. Two implementations: this device only, and Supabase.
 * Everything above this line is written once and works against either.
 */
export interface Backend {
  readonly kind: 'local' | 'supabase'
  /** A short line for the footer: what is saved, and where. */
  describe(): string
  load(): Promise<Snapshot>
  saveConfig(config: Config): Promise<void>
  saveActivities(activities: Activity[]): Promise<void>
  saveDay(day: Day): Promise<void>
  deleteDay(date: string): Promise<void>
  saveEntry(entry: JournalEntry): Promise<void>
  deleteEntry(id: string): Promise<void>
  /** Many days and notes at once, added to what is held; nothing is removed. */
  saveMany(days: Day[], entries: JournalEntry[]): Promise<void>
  /** Used by restore and import; replaces wholesale. */
  replaceAll(snapshot: Snapshot): Promise<void>
  /** Changes the server would never accept, kept with the reason. Synced backends only. */
  refused?(): Promise<Refused[]>
  forgetRefused?(): Promise<void>
  /** Lets go of anything the backend is listening to. Not every one listens. */
  dispose?(): void
}
