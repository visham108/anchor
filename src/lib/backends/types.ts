import type { Activity, Config, Day, JournalEntry } from '../types'
import type { Refused } from './outbox'

/** A picture's bytes, under the id its note refers to it by. */
export interface PhotoBlob {
  id: string
  blob: Blob
}

/** What changed elsewhere. */
export interface News {
  days: Day[]
  entries: JournalEntry[]
  /** Ids of notes deleted. */
  gone: string[]
  /** The settings and the boxes whole, when either changed. */
  config?: Config
  activities?: Activity[]
}

/** Everything Anchor holds. Personal history is small enough to keep in memory. */
export interface Snapshot {
  config: Config
  activities: Activity[]
  days: Record<string, Day>
  journal: JournalEntry[]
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
  /**
   * Keeps pictures on this device. A synced backend sends each one to the
   * account once a note that holds it is saved, so a picture never reaches
   * the server without the note it belongs to.
   */
  savePhotos(photos: PhotoBlob[]): Promise<void>
  /** A picture's bytes: from this device, or fetched and kept if synced. Null when it is nowhere. */
  photo(id: string): Promise<Blob | null>
  /** A small copy for lists, made on this device and kept only here. */
  savedThumb(id: string): Promise<Blob | null>
  saveThumb(id: string, blob: Blob): Promise<void>
  /** Changes the server would never accept, kept with the reason. Synced backends only. */
  refused?(): Promise<Refused[]>
  forgetRefused?(): Promise<void>
  /**
   * What changed in the account since they were last read: on
   * another device, or by a connected AI app. `mine` says what is being
   * edited here right now; those are left alone, as is anything still waiting
   * to be sent. Synced backends only.
   */
  news?(mine: (key: string) => boolean): Promise<News>
  /** False when the record on screen is this device's copy, the account being out of reach. Synced backends only. */
  fresh?(): boolean
  /** Lets go of anything the backend is listening to. Not every one listens. */
  dispose?(): void
}
