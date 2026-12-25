import type { Activity, Config, Day, DevoteeType } from '../types'
import { daysBetween, toMinutes } from '../date'
import { isTracked, minutesReader } from '../day'
import { scoreDay, type DayScore } from './scoring'

/**
 * Streak badges, carried over from the Sādhana app with its two readings:
 * which badges are live right now, and how many times each has ever been won.
 */

export interface BadgeDay {
  date: string
  score: DayScore
  japaRounds: number
  hearingMinutes: number
  readingMinutes: number
  sevaMinutes: number
  wakeAt: string | null
  morningProgramScore: number
}

export interface BadgeDef {
  id: string
  emoji: string
  name: string
  /** Consecutive qualifying days needed. */
  days: number
  description: string
  qualifies: (d: BadgeDay, config: SealConfig) => boolean
}

/** The settings a seal reads. */
export type SealConfig = Pick<Config, 'devoteeType' | 'japaRoundsTarget'>

const SEVA_FULL: Record<DevoteeType, number> = { temple: 360, grhastha: 60 }

/** In display order, easiest first. The chanting seal asks for the daily rounds set in Settings, sixteen unless changed. */
export const badgesFor = (config: SealConfig): BadgeDef[] => [
  {
    id: 'brahma-muhurta',
    emoji: '🌅',
    name: 'Brahma Muhūrta Sādhaka',
    days: 7,
    description: 'A full morning program, seven days running',
    qualifies: (d) => d.morningProgramScore === 100,
  },
  {
    id: 'perfect-week',
    emoji: '🌟',
    name: 'Perfect Week',
    days: 7,
    description: 'Every one of the seven categories at 100, seven days running',
    qualifies: (d) =>
      d.score.missing.length === 0 &&
      Object.values(d.score.components).every((v) => v === 100),
  },
  {
    id: 'seva-superstar',
    emoji: '🙏',
    name: 'Sevā Superstar',
    days: 10,
    description: 'Full sevā every day for ten days',
    qualifies: (d, c) => d.sevaMinutes >= SEVA_FULL[c.devoteeType],
  },
  {
    id: 'consistent-chanter',
    emoji: '📿',
    name: 'Consistent Chanter',
    days: 14,
    description: `${config.japaRoundsTarget === 16 ? 'Sixteen' : config.japaRoundsTarget} rounds or more, fourteen days running`,
    qualifies: (d, c) => d.japaRounds >= c.japaRoundsTarget,
  },
  {
    id: 'sravanam-kirtanam',
    emoji: '🎧',
    name: 'Śravaṇaṁ Kīrtanam',
    days: 15,
    description: 'Two hours of hearing and reading together, fifteen days running',
    qualifies: (d) => d.hearingMinutes + d.readingMinutes >= 120,
  },
  {
    id: 'sadhana-soldier',
    emoji: '🛡️',
    name: 'Sādhana Soldier',
    days: 30,
    description: 'Something recorded every day for a month',
    qualifies: () => true,
  },
  {
    id: 'early-bird',
    emoji: '☀️',
    name: 'Early Bird',
    days: 30,
    description: 'Up by 04:30 for thirty days',
    qualifies: (d) => {
      const m = toMinutes(d.wakeAt)
      return m != null && m <= 4 * 60 + 30
    },
  },
  {
    id: 'sadhana-veteran',
    emoji: '🎖️',
    name: 'Sādhana Veteran',
    days: 90,
    description: 'Ninety days without a gap',
    qualifies: () => true,
  },
]

export interface BadgeStatus {
  def: BadgeDef
  /** Length of the qualifying run ending at the most recent entry. */
  currentRun: number
  /** True when that run is long enough and recent enough to count as live. */
  active: boolean
  /** Lifetime times won. */
  timesWon: number
  /** Dates each win completed, oldest first. */
  wonOn: string[]
  /** Longest qualifying run ever, and the date it ended. */
  bestRun: number
  bestRunEnded: string | null
}

/** A streak stays live while the latest entry is within this many days. */
export const ACTIVE_GRACE_DAYS = 2

/**
 * Counts one badge across the whole history.
 *
 * `days` must be the logged days only, sorted oldest first. A gap in the dates
 * breaks a run, and so does a day that does not qualify.
 */
export function evaluateBadge(
  def: BadgeDef,
  days: BadgeDay[],
  config: SealConfig,
  today: string,
): BadgeStatus {
  let run = 0
  let awarded = false
  let best = 0
  let bestEnded: string | null = null
  const wonOn: string[] = []
  let prev: string | null = null

  for (const d of days) {
    const consecutive = prev != null && daysBetween(prev, d.date) === 1
    const ok = def.qualifies(d, config)

    if (!ok) {
      run = 0
      awarded = false
    } else {
      run = consecutive ? run + 1 : 1
      if (!consecutive) awarded = false
      if (run > best) {
        best = run
        bestEnded = d.date
      }
      // Won once per unbroken streak, not once a day.
      if (run >= def.days && !awarded) {
        awarded = true
        wonOn.push(d.date)
      }
    }
    prev = d.date
  }

  const last = days.length ? days[days.length - 1] : null
  const recent = last != null && daysBetween(last.date, today) <= ACTIVE_GRACE_DAYS
  const currentRun = recent ? run : 0

  return {
    def,
    currentRun,
    active: recent && run >= def.days,
    timesWon: wonOn.length,
    wonOn,
    bestRun: best,
    bestRunEnded: bestEnded,
  }
}

export function evaluateBadges(days: BadgeDay[], config: SealConfig, today: string): BadgeStatus[] {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date))
  return badgesFor(config).map((def) => evaluateBadge(def, sorted, config, today))
}

/**
 * The whole record as the badges read it: logged days only, oldest first.
 * Today is never counted against a run: a wake time logged this morning must
 * not end a streak that tonight's bedtime may still complete.
 */
export function badgeHistory(stored: Record<string, Day>, activities: Activity[], config: Config, today: string): BadgeDay[] {
  const live = activities.filter((a) => a.enabled)
  return Object.values(stored)
    .filter((d) => d.date !== today && isTracked(d))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const get = minutesReader(live, d)
      const score = scoreDay(d, config, get)
      return {
        date: d.date,
        score,
        japaRounds: d.japaRounds ?? 0,
        hearingMinutes: get('hear'),
        readingMinutes: get('read'),
        sevaMinutes: get('seva'),
        wakeAt: d.wakeAt,
        morningProgramScore: score.components.morningProgram ?? 0,
      }
    })
}
