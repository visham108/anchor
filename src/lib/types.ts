/** Category keys, as used by the reference app and the CSS custom properties. */
export type CategoryKey = 's' | 'm' | 'f' | 'b' | 'p'

export const CATEGORIES: Record<CategoryKey, string> = {
  s: 'Spiritual',
  m: 'Professional and growth',
  f: 'Family',
  b: 'Body',
  p: 'Projects',
}

/** Maps the category labels used in the Timebox CSV exports back to keys. */
export const CATEGORY_BY_LABEL: Record<string, CategoryKey> = {
  Spiritual: 's',
  'Professional and growth': 'm',
  Family: 'f',
  Body: 'b',
  Projects: 'p',
}

export interface Activity {
  id: string
  name: string
  description: string
  category: CategoryKey
  /** Daily minimum in minutes on a work day. */
  minWork: number
  /** Daily minimum in minutes on a non-work day. */
  minOff: number
  position: number
  enabled: boolean
}

export type DayType = 'reg' | 'ek'

/**
 * The morning program: which parts you were at, and how long you were there
 * in all.
 *
 * Arrival times were dropped at the user's request. Each part is simply
 * attended or not, and the time is one number for the whole morning rather
 * than a clock reading per part. A record from before that change, holding an
 * arrival time, reads as attended (see readProgram).
 */
export interface MorningProgram {
  mangala: boolean
  japaSession: boolean
  guruPuja: boolean
  bhagavatam: boolean
  /** Minutes at the program in all. Null when not given. */
  minutes: number | null
}

export const EMPTY_PROGRAM: MorningProgram = {
  mangala: false,
  japaSession: false,
  guruPuja: false,
  bhagavatam: false,
  minutes: null,
}

/** The most minutes the program's total accepts: six hours. */
export const PROGRAM_MINUTES_MAX = 360

function attended(v: unknown): boolean {
  // An arrival time from before times were dropped still means "I was there".
  return v === true || (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v))
}

/** Reads a stored morning program of any vintage. */
export function readProgram(raw: unknown): MorningProgram {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const m = typeof o.minutes === 'number' && Number.isFinite(o.minutes) ? Math.round(o.minutes) : null
  return {
    mangala: attended(o.mangala),
    japaSession: attended(o.japaSession),
    guruPuja: attended(o.guruPuja),
    bhagavatam: attended(o.bhagavatam),
    minutes: m != null && m > 0 ? Math.min(m, PROGRAM_MINUTES_MAX) : null,
  }
}

/** How much of a box was done alongside another: all of it, or so many seconds. */
export type Parallel = 'all' | number

export interface Day {
  /** 'YYYY-MM-DD' in the user's timezone. */
  date: string
  type: DayType
  /** Explicit non-work choice. `null` means "use the weekday default". */
  off: boolean | null
  gymOff: boolean
  /** Seconds logged per activity id. Stored in seconds, shown in minutes. */
  log: Record<string, number>
  /**
   * Time in a box that was spent alongside another box, by activity id: the
   * whole of it ('all', which follows the box as its minutes change) or a
   * number of seconds. It still counts for its own box, its minimum and
   * sādhana; it is only counted once in the time given. Missing on days
   * kept before it existed, which reads as none.
   */
  parallel?: Record<string, Parallel>
  /**
   * Locked by hand, so its record cannot be changed by mistake. Every day
   * before today is locked anyway (see isLocked); this is for today. Missing
   * on days kept before it existed, which reads as not locked.
   */
  locked?: boolean
  /**
   * Marked by hand once everything for the day is in. It says so and no more:
   * nothing is scored by it, and the day can still be changed. Missing on
   * days kept before it existed, which reads as not marked.
   */
  entered?: boolean
  wakeAt: string | null
  sleepAt: string | null
  japaRounds: number | null
  morningProgram: MorningProgram
  blooped: boolean
  bloopNote: string
  /** Scores the old Sādhana app recorded, kept for reference only. */
  legacyScores: Record<string, number> | null
}

export interface JournalEntry {
  id: string
  /** ISO timestamp of when it was written. */
  at: string
  /** 'YYYY-MM-DD' local day the entry belongs to. */
  date: string
  title: string
  body: string
  tags: string[]
  mood: number | null
  pinned: boolean
  createdAt: string
  updatedAt: string
  /** Pictures kept with the note, in the order they were added. */
  photos?: PhotoRef[]
  /** Where it was written, as the place was named then. */
  place?: string
  /** The weather when it was written, as a short line: "28 °C, haze". */
  weather?: string
}

/**
 * An attachment on a note: a picture, a PDF or a document. The bytes are kept
 * apart from the note, on the device and in the account's private store,
 * under this id; the note carries only the reference, so the record stays
 * small and quick to load. (Called a photo where it began, and still kept in
 * a note's `photos`, so older notes and backups read unchanged.)
 */
export interface PhotoRef {
  id: string
  /** The file's type, e.g. image/jpeg or application/pdf. */
  type: string
  /** The file's name as it was attached. Pictures from an import have none. */
  name?: string
  /** Its size in bytes, when known. */
  size?: number
}

export type DevoteeType = 'temple' | 'grhastha'
export type ImmersionBasis = 'day' | 'waking'
export type ThemeChoice = 'system' | 'light' | 'dark'

export interface Config {
  devoteeType: DevoteeType
  /**
   * Rounds that score 100 on a regular day. The japa box's minimum is this
   * many rounds' worth of minutes, so entering the rounds fills the box
   * exactly: one number, asked once.
   */
  japaRoundsTarget: number
  /** Rounds that score 100 on Ekādaśī; also drives the Ekādaśī japa minimum. */
  japaEkadasiRounds: number
  /** Minutes per round, the link between rounds and the japa time box. */
  minutesPerRound: number
  /**
   * How long your ārati runs. Ticking Maṅgala Ārati in the morning program
   * puts this many minutes in the Ārati box, because attending is the time:
   * being there and then typing how long you were there is the same answer
   * twice.
   */
  aratiMinutes: number
  /** Weekdays (0 = Sunday) that default to non-work. */
  offDays: number[]
  immersionBasis: ImmersionBasis
  calendarPlace: string
  autoEkadasi: boolean
  theme: ThemeChoice
  timezone: string
  /**
   * The default boxes this record has already been given, by id. A default
   * added in a later version is added to a record once, and never again if
   * it is then taken away. Absent on records older than the field.
   */
  knownBoxes?: string[]
}

export const DEFAULT_CONFIG: Config = {
  devoteeType: 'grhastha',
  japaRoundsTarget: 16,
  japaEkadasiRounds: 25,
  minutesPerRound: 7.5,
  aratiMinutes: 45,
  offDays: [],
  immersionBasis: 'day',
  calendarPlace: 'new-delhi',
  autoEkadasi: true,
  theme: 'system',
  timezone: 'Asia/Kolkata',
}

/**
 * The fourteen boxes, in display order — the twelve of SPEC §2 and two more.
 *
 * Project work is the newest and the only one not in the original spec. It is
 * there because building something of your own had nowhere to go: Professional
 * work is the job, Professional study is input, and Ideation is explicitly the
 * thinking about ventures rather than the making of them. Without a box of its
 * own, the hours spent building land under whichever of those is least wrong,
 * and then cannot be seen.
 */
export const DEFAULT_ACTIVITIES: Activity[] = [
  // 120 minutes is 16 rounds at 7.5 each — the same 16 that scores 100, so
  // chanting your vow fills the box exactly rather than leaving it just short.
  { id: 'japa', name: 'Japa', description: '16 rounds · 2h', category: 's', minWork: 120, minOff: 120, position: 1, enabled: true },
  { id: 'hear', name: 'Hearing', description: 'Lectures, kīrtana, kathā', category: 's', minWork: 30, minOff: 60, position: 2, enabled: true },
  { id: 'read', name: 'Reading', description: 'Śrīla Prabhupāda’s books', category: 's', minWork: 30, minOff: 60, position: 3, enabled: true },
  { id: 'shloka', name: 'Śloka recitation', description: 'Preferably with the children', category: 's', minWork: 20, minOff: 20, position: 4, enabled: true },
  { id: 'study', name: 'Professional study', description: 'Deep study, phone away', category: 'm', minWork: 120, minOff: 120, position: 5, enabled: true },
  { id: 'pod', name: 'Podcasts, webinars and tech news', description: 'Professional podcasts, webinars, video lessons, articles, tech news', category: 'm', minWork: 30, minOff: 30, position: 6, enabled: true },
  { id: 'work', name: 'Professional work', description: 'Focused work', category: 'm', minWork: 120, minOff: 30, position: 7, enabled: true },
  { id: 'seva', name: 'Sevā', description: 'Serving Guru Mahārāja, Śrīla Prabhupāda and the mission', category: 's', minWork: 30, minOff: 60, position: 8, enabled: true },
  { id: 'idea', name: 'Ideation', description: 'Thought leadership: ideas for the movement, ventures and business', category: 'm', minWork: 30, minOff: 30, position: 9, enabled: true },
  { id: 'teach', name: 'Teaching children', description: 'Lessons, one-to-one time', category: 'f', minWork: 30, minOff: 30, position: 10, enabled: true },
  { id: 'story', name: 'Story time', description: 'Stories told or read together', category: 'f', minWork: 15, minOff: 15, position: 11, enabled: true },
  { id: 'arati', name: 'Ārati and kīrtana', description: 'Preferably with the children', category: 's', minWork: 15, minOff: 15, position: 12, enabled: true },
  { id: 'gym', name: 'Fitness and yoga', description: 'Strength and conditioning', category: 'b', minWork: 45, minOff: 45, position: 13, enabled: true },
  { id: 'proj', name: 'Project work', description: 'Building your own: apps, writing, ventures', category: 'p', minWork: 30, minOff: 30, position: 14, enabled: true },
]

/**
 * Default boxes that joined later, by the first day they ask for time. A day
 * from before then is judged by the boxes it had: one that was complete stays
 * complete. Time put on an earlier day still counts as given.
 */
export const ASKS_SINCE: Record<string, string> = { story: '2026-12-24' }

/**
 * Default boxes whose name or description has since changed. A record still
 * holding the old words takes the new ones; words you chose are left alone.
 */
export const RENAMED_DEFAULTS: Array<{ id: string; from: string; fromDescription: string }> = [
  { id: 'pod', from: 'Podcasts and webinars', fromDescription: 'Professional podcasts, webinars, video lessons, articles' },
  // Stories have a box of their own now.
  { id: 'teach', from: 'Teaching children', fromDescription: 'Lessons, stories, one-to-one time' },
]

/** Old default names brought up to date; a name or description you set yourself stays. */
export function renameDefaults(activities: Activity[]): Activity[] {
  let changed = false
  const out = activities.map((a) => {
    const rename = RENAMED_DEFAULTS.find((r) => r.id === a.id && r.from === a.name)
    const now = rename && DEFAULT_ACTIVITIES.find((d) => d.id === a.id)
    if (!rename || !now) return a
    if (a.name === now.name && a.description !== rename.fromDescription) return a
    changed = true
    return { ...a, name: now.name, description: a.description === rename.fromDescription ? now.description : a.description }
  })
  return changed ? out : activities
}
