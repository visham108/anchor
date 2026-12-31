import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseCsvRows } from '../../src/lib/import/csv'
import { importSadhanaCsv } from '../../src/lib/import/sadhana'
import {
  scoreWake, scoreSleep, scoreMinutes, scoreSeva,
  scoreMorningProgram, scoreInputs,
} from '../../src/lib/sadhana/scoring'
import { sadhanaMinutes } from '../../src/lib/sadhana/immersion'
import { DEFAULT_CONFIG } from '../../src/lib/types'

/**
 * Replays a 341-day export through the ported scoring engine.
 *
 * The port was first proved against a real year of the old app's export:
 * every component score it recorded came back out of Anchor's own functions,
 * for every day, and immersion matched to the decimal place. That file is not
 * kept in this public repository. The sample that stands in for it has the
 * same columns, and its score columns were written by a separate restatement
 * of the old rules (scripts/make-sample-fixtures.ts), so this still checks one
 * statement of the rules against the other. Two things are expected to differ:
 * japa, by the cap, and immersion, by the morning program, which Anchor scores
 * but no longer counts as immersion.
 */

const csv = readFileSync(resolve(__dirname, '../fixtures/sadhana-sample.csv'), 'utf8')
const rows = parseCsvRows(csv)
const devoteeType = 'grhastha' as const

/** The japa tiers as the old app scored them, before the 100 ceiling. */
function legacyJapaScore(rounds: number): number {
  if (rounds >= 25) return 150
  if (rounds >= 17) return 125
  if (rounds >= 16) return 100
  if (rounds >= 8) return 50
  if (rounds >= 4) return 25
  if (rounds >= 1) return 10
  return 0
}

describe('sādhana export replay', () => {
  it('reads all 341 days', () => {
    expect(rows.length).toBe(341)
    const { days, skipped } = importSadhanaCsv(csv)
    expect(skipped).toEqual([])
    expect(days.length).toBe(341)
  })

  it('reproduces every wake score', () => {
    for (const r of rows) {
      expect(scoreWake(r.wake_time), `wake ${r.wake_time} on ${r.date}`).toBe(Number(r.wake_score))
    }
  })

  it('reproduces every sleep score', () => {
    for (const r of rows) {
      expect(scoreSleep(r.sleep_time), `sleep ${r.sleep_time} on ${r.date}`).toBe(Number(r.sleep_score))
    }
  })

  it('reproduces every hearing and reading score', () => {
    for (const r of rows) {
      expect(scoreMinutes(Number(r.hearing_minutes)), `hearing on ${r.date}`).toBe(Number(r.hearing_score))
      expect(scoreMinutes(Number(r.reading_minutes)), `reading on ${r.date}`).toBe(Number(r.reading_score))
    }
  })

  it('reproduces every sevā score', () => {
    for (const r of rows) {
      expect(scoreSeva(Number(r.seva_minutes), devoteeType), `sevā on ${r.date}`).toBe(Number(r.seva_score))
    }
  })

  it('reproduces every morning-program score', () => {
    const { days } = importSadhanaCsv(csv)
    days.forEach((day, i) => {
      expect(scoreMorningProgram(day.morningProgram), `program on ${day.date}`).toBe(
        Number(rows[i].morning_program_score),
      )
    })
  })

  it('reproduces every overall score under the old japa tiers', () => {
    const { days } = importSadhanaCsv(csv)
    days.forEach((day, i) => {
      const r = rows[i]
      const parts = [
        scoreWake(day.wakeAt),
        scoreSleep(day.sleepAt),
        scoreMinutes(Number(r.hearing_minutes)),
        scoreMinutes(Number(r.reading_minutes)),
        scoreSeva(Number(r.seva_minutes), devoteeType),
        legacyJapaScore(day.japaRounds ?? 0),
        scoreMorningProgram(day.morningProgram),
      ].filter((v): v is number => v != null)
      const mean = parts.reduce((a, b) => a + b, 0) / parts.length
      expect(mean, `overall on ${day.date}`).toBeCloseTo(Number(r.overall_score), 2)
    })
  })

  it('reproduces every immersion percentage, less the morning program', () => {
    const { days } = importSadhanaCsv(csv)
    // The sample has to hold attended mornings, or this proves nothing.
    expect(days.some((d) => d.morningProgram.mangala || d.morningProgram.guruPuja)).toBe(true)
    days.forEach((day, i) => {
      const r = rows[i]
      // The old export has no ārati or śloka column, so on these days the
      // only spiritual minutes are the three it did record.
      const pct = (sadhanaMinutes({
        japaRounds: day.japaRounds,
        spiritualMinutes:
          Number(r.hearing_minutes) + Number(r.reading_minutes) + Number(r.seva_minutes),
        minutesPerRound: DEFAULT_CONFIG.minutesPerRound,
      }) / 1440) * 100
      // The old app added 45 minutes each for Maṅgala Ārati and Guru Pūjā.
      // Anchor leaves the morning program to the score, so that allowance is
      // the whole difference: put it back and the old figure returns.
      const program = day.morningProgram
      const allowance = (((program.mangala ? 45 : 0) + (program.guruPuja ? 45 : 0)) / 1440) * 100
      // The export carries one decimal place.
      expect(Number((pct + allowance).toFixed(1)), `immersion on ${day.date}`)
        .toBeCloseTo(Number(r.sadhana_immersion_pct), 1)
    })
  })

  it('caps japa at 100 and reports the rest as beyond', () => {
    const { days } = importSadhanaCsv(csv)
    for (const day of days) {
      const score = scoreInputs({
        wakeAt: day.wakeAt,
        sleepAt: day.sleepAt,
        hearingMinutes: 0,
        readingMinutes: 0,
        sevaMinutes: 0,
        japaRounds: day.japaRounds,
        morningProgram: day.morningProgram,
        roundTarget: DEFAULT_CONFIG.japaRoundsTarget,
        devoteeType,
      })
      const rounds = day.japaRounds ?? 0
      const target = DEFAULT_CONFIG.japaRoundsTarget
      if (rounds >= target) {
        expect(score.components.japa, day.date).toBe(100)
        expect(score.beyondRounds, day.date).toBe(rounds - target)
      } else {
        expect(score.components.japa, day.date).toBeLessThan(100)
        expect(score.beyondRounds, day.date).toBe(0)
      }
      expect(score.overall!).toBeLessThanOrEqual(100)
    }
    // Both kinds of day are in the sample, so both branches above ran.
    expect(days.some((d) => (d.japaRounds ?? 0) > DEFAULT_CONFIG.japaRoundsTarget)).toBe(true)
    expect(days.some((d) => (d.japaRounds ?? 0) < DEFAULT_CONFIG.japaRoundsTarget)).toBe(true)
  })

  it('never produces an overall above 100 across the whole history', () => {
    const { days } = importSadhanaCsv(csv)
    for (const day of days) {
      const mins = (id: string) => Math.round((day.log[id] ?? 0) / 60)
      const score = scoreInputs({
        wakeAt: day.wakeAt,
        sleepAt: day.sleepAt,
        hearingMinutes: mins('hear'),
        readingMinutes: mins('read'),
        sevaMinutes: mins('seva'),
        japaRounds: day.japaRounds,
        morningProgram: day.morningProgram,
        roundTarget: DEFAULT_CONFIG.japaRoundsTarget,
        devoteeType,
      })
      expect(score.overall!).toBeLessThanOrEqual(100)
      expect(score.overall!).toBeGreaterThanOrEqual(0)
    }
  })
})
