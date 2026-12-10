import type { Activity, CategoryKey, Day } from '../types'
import { CATEGORY_BY_LABEL, DEFAULT_ACTIVITIES } from '../types'
import { blankDay } from '../day'
import { isDayKey } from '../date'
import { safeDay } from '../limits'

/**
 * Reads the Daily Timebox exports.
 *
 * Two shapes are accepted:
 *  - the JSON export (`schema_version: 1`), whose `raw.days[]` carries the
 *    unrounded truth as `log_seconds`;
 *  - the artifact's own `stb2` localStorage blob, `{ cfg, days: { key: … } }`.
 *
 * The derived CSVs in the same export are summaries of this data, so they are
 * only used when the JSON is absent.
 */

export interface TimeboxImportResult {
  days: Day[]
  activities: Activity[] | null
  settings: { japaEkadasiMinutes?: number; checkInHours?: number; quietFrom?: string; quietTo?: string; offDays?: number[] } | null
  skipped: Array<{ key: string; reason: string }>
}

interface RawDay {
  date?: unknown
  type?: unknown
  off?: unknown
  gymOff?: unknown
  log_seconds?: unknown
  log?: unknown
}

function cleanLog(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v)
    if (!Number.isFinite(n) || n <= 0) continue
    // Exported seconds can carry a stray fraction; minutes are what we show.
    out[id] = Math.max(0, Math.round(n))
  }
  return out
}

function readRawDay(raw: RawDay, fallbackKey?: string): Day | null {
  const date = typeof raw.date === 'string' ? raw.date : fallbackKey
  if (!date || !isDayKey(date)) return null
  return {
    ...blankDay(date),
    type: raw.type === 'ek' ? 'ek' : 'reg',
    off: typeof raw.off === 'boolean' ? raw.off : null,
    gymOff: raw.gymOff === true,
    log: cleanLog(raw.log_seconds ?? raw.log),
  }
}

function readActivities(list: unknown): Activity[] | null {
  if (!Array.isArray(list) || !list.length) return null
  const out: Activity[] = []
  list.forEach((item, i) => {
    if (!item || typeof item !== 'object') return
    const o = item as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id : null
    if (!id) return
    const label = typeof o.category === 'string' ? o.category : ''
    const known = DEFAULT_ACTIVITIES.find((a) => a.id === id)
    const category: CategoryKey = CATEGORY_BY_LABEL[label] ?? known?.category ?? 'm'
    const minWork = Number(o.minimum_work_day ?? o.minWork ?? known?.minWork ?? 30)
    const minOff = Number(o.minimum_non_work_day ?? o.minOff ?? known?.minOff ?? minWork)
    out.push({
      id,
      name: typeof o.name === 'string' ? o.name : (known?.name ?? id),
      description: typeof o.description === 'string' ? o.description : (known?.description ?? ''),
      category,
      minWork: Math.max(1, Math.round(minWork)),
      minOff: Math.max(1, Math.round(minOff)),
      position: Number(o.order ?? o.position ?? i + 1),
      enabled: o.enabled !== false,
    })
  })
  return out.length ? out : null
}

export function looksLikeTimeboxJson(text: string): boolean {
  return text.includes('"Daily Timebox"') || text.includes('"log_seconds"') || text.includes('"gymOff"')
}

export function importTimeboxJson(text: string): TimeboxImportResult {
  const skipped: Array<{ key: string; reason: string }> = []
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    throw new Error(`That file is not valid JSON: ${(e as Error).message}`)
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('That file does not hold a Timebox export.')

  const root = parsed as Record<string, unknown>
  const days: Day[] = []

  // Preferred: the export's raw.days array.
  const raw = (root.raw as Record<string, unknown> | undefined)?.days
  if (Array.isArray(raw)) {
    for (const r of raw) {
      const d = readRawDay(r as RawDay)
      if (d) days.push(d)
      else skipped.push({ key: String((r as RawDay)?.date ?? '?'), reason: 'unreadable date' })
    }
  } else if (root.days && typeof root.days === 'object' && !Array.isArray(root.days)) {
    // The artifact's localStorage blob.
    for (const [key, r] of Object.entries(root.days as Record<string, unknown>)) {
      const d = readRawDay((r ?? {}) as RawDay, key)
      if (d) days.push(d)
      else skipped.push({ key, reason: 'unreadable date' })
    }
  } else if (Array.isArray(root.days)) {
    // The summarised `days` array: entries carry minutes, not seconds.
    for (const item of root.days as Array<Record<string, unknown>>) {
      const date = typeof item.date === 'string' ? item.date : ''
      if (!isDayKey(date)) {
        skipped.push({ key: date || '?', reason: 'unreadable date' })
        continue
      }
      const log: Record<string, number> = {}
      for (const e of (item.entries as Array<Record<string, unknown>>) ?? []) {
        const id = typeof e.activity_id === 'string' ? e.activity_id : null
        const m = Number(e.minutes)
        if (id && Number.isFinite(m) && m > 0) log[id] = Math.round(m) * 60
      }
      days.push({
        ...blankDay(date),
        type: item.day_type === 'ekadashi' ? 'ek' : 'reg',
        off: item.schedule === 'non-work' ? true : item.schedule === 'work' ? false : null,
        gymOff: item.gym === 'rest',
        log,
      })
    }
  }

  const s = (root.settings ?? (root.cfg as Record<string, unknown>)) as Record<string, unknown> | undefined
  const quiet = s?.quiet_hours as Record<string, unknown> | undefined
  const settings = s
    ? {
        japaEkadasiMinutes: Number(s.japa_ekadashi_minutes ?? s.japaEk) || undefined,
        checkInHours: Number(s.checkin_every_hours ?? s.every) || undefined,
        quietFrom: typeof quiet?.from === 'string' ? quiet.from : typeof s.qf === 'string' ? s.qf : undefined,
        quietTo: typeof quiet?.to === 'string' ? quiet.to : typeof s.qt === 'string' ? s.qt : undefined,
        offDays: Array.isArray(s.non_work_days_by_default)
          ? (s.non_work_days_by_default as number[])
          : Array.isArray(s.offDays)
            ? (s.offDays as number[])
            : undefined,
      }
    : null

  return { days: days.map(safeDay), activities: readActivities(root.activities), settings, skipped }
}
