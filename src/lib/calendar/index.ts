import { PLACES, type Place } from './astro'

export { PLACES, type Place } from './astro'
export { ekadasiBetween, ARUNODAYA_MINUTES, type EkadasiEvent } from './tithi'

/** One row as the generated file stores it. */
interface Row {
  d: string
  p: 's' | 'k'
  m?: 1
  b?: [string, string]
}

interface CalendarFile {
  place: string
  placeName: string
  from: number
  to: number
  ekadasi: Row[]
}

export interface EkadasiDay {
  date: string
  paksha: 'sukla' | 'krsna'
  mahadvadasi: boolean
  /** Local date-times, 'YYYY-MM-DDTHH:MM'. */
  parana: { from: string; to: string } | null
}

/**
 * The generated tables are loaded on demand, one place at a time, so a build
 * only ever ships the bytes for the place in use.
 */
// TypeScript widens the literal types in an imported JSON module, so the
// shape is asserted here and guarded by tests/unit/calendar.test.ts.
const loaders: Record<string, () => Promise<{ default: unknown }>> = {
  'new-delhi': () => import('../../data/vaisnava/new-delhi.json'),
  mumbai: () => import('../../data/vaisnava/mumbai.json'),
  vrindavan: () => import('../../data/vaisnava/vrindavan.json'),
  mayapur: () => import('../../data/vaisnava/mayapur.json'),
}

export class VaisnavaCalendar {
  readonly place: Place
  readonly from: number
  readonly to: number
  private readonly byDate: Map<string, EkadasiDay>
  private readonly dates: string[]

  constructor(file: CalendarFile, place: Place) {
    this.place = place
    this.from = file.from
    this.to = file.to
    this.byDate = new Map()
    this.dates = []
    for (const r of file.ekadasi) {
      this.byDate.set(r.d, {
        date: r.d,
        paksha: r.p === 's' ? 'sukla' : 'krsna',
        mahadvadasi: r.m === 1,
        parana: r.b ? { from: r.b[0], to: r.b[1] } : null,
      })
      this.dates.push(r.d)
    }
    this.dates.sort()
  }

  /** Whether the table covers this date at all. */
  covers(date: string): boolean {
    const y = Number(date.slice(0, 4))
    return y >= this.from && y <= this.to
  }

  get(date: string): EkadasiDay | null {
    return this.byDate.get(date) ?? null
  }

  isEkadasi(date: string): boolean {
    return this.byDate.has(date)
  }

  /** The next Ekādaśī strictly after `date`, if the table reaches that far. */
  next(date: string): EkadasiDay | null {
    for (const d of this.dates) if (d > date) return this.byDate.get(d) ?? null
    return null
  }

  /** Every Ekādaśī in an inclusive range. */
  between(from: string, to: string): EkadasiDay[] {
    return this.dates
      .filter((d) => d >= from && d <= to)
      .map((d) => this.byDate.get(d)!)
  }
}

const cache = new Map<string, Promise<VaisnavaCalendar>>()

export function loadCalendar(slug: string): Promise<VaisnavaCalendar> {
  const place = PLACES[slug] ?? PLACES['new-delhi']
  const key = place.slug
  let found = cache.get(key)
  if (!found) {
    const load = loaders[key] ?? loaders['new-delhi']
    found = load().then((m) => new VaisnavaCalendar(m.default as CalendarFile, place))
    cache.set(key, found)
  }
  return found
}
