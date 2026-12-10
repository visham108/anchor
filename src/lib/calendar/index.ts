import { PLACES, type Place } from './astro'

export { PLACES, type Place } from './astro'
export { ekadasiBetween, mahadvadasiName, ARUNODAYA_MINUTES, type EkadasiEvent, type FastKind } from './tithi'
import { mahadvadasiName, type FastKind } from './tithi'

/** One row as the generated file stores it. */
interface Row {
  d: string
  p: 's' | 'k'
  /** Why the fast is on this day, when it is not plain Ekādaśī. */
  k?: FastKind
  /** Pāraṇa: from, and to when the window has an end. */
  b?: [string] | [string, string]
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
  kind: FastKind
  mahadvadasi: boolean
  /** The mahādvādaśī's published name, e.g. 'Vyañjulī', or null. */
  name: string | null
  /** Local date-times, 'YYYY-MM-DDTHH:MM'. `to` is null for "after `from`". */
  parana: { from: string; to: string | null } | null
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
        kind: r.k ?? 'ekadasi',
        mahadvadasi: mahadvadasiName(r.k ?? 'ekadasi') !== null,
        name: mahadvadasiName(r.k ?? 'ekadasi'),
        parana: r.b ? { from: r.b[0], to: r.b[1] ?? null } : null,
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
    const loading = load().then((m) => new VaisnavaCalendar(m.default as CalendarFile, place))
    cache.set(key, loading)
    // A failed load is forgotten, so the next call tries again rather than
    // handing back the same failure for the rest of the session.
    loading.catch(() => {
      if (cache.get(key) === loading) cache.delete(key)
    })
    found = loading
  }
  return found
}
