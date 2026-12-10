/**
 * Generates the Ekādaśī tables Anchor ships with.
 *
 *   npm run calendar
 *
 * Dates are computed, not copied, by the rules ISKCON's GCal applies, and the
 * result is checked by tests/unit/calendar.test.ts against published ISKCON dates. Rerun
 * this when the range needs widening or another place is added.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLACES } from '../src/lib/calendar/astro'
import { ekadasiBetween } from '../src/lib/calendar/tithi'

const FROM = 2015
const TO = 2040
const here = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(here, '../src/data/vaisnava')

mkdirSync(outDir, { recursive: true })

for (const place of Object.values(PLACES)) {
  const events = ekadasiBetween(FROM, TO, place)
  const file = {
    place: place.slug,
    placeName: place.name,
    from: FROM,
    to: TO,
    generatedAt: new Date().toISOString(),
    // Compact rows: date, pakṣa, why the fast is on this day (left out for
    // plain Ekādaśī), pāraṇa window (local stamps; one stamp means "after").
    ekadasi: events.map((e) => ({
      d: e.date,
      p: e.paksha === 'sukla' ? 's' : 'k',
      ...(e.kind !== 'ekadasi' ? { k: e.kind } : {}),
      ...(e.parana ? { b: e.parana.to ? [e.parana.from, e.parana.to] : [e.parana.from] } : {}),
    })),
  }
  const path = resolve(outDir, `${place.slug}.json`)
  writeFileSync(path, JSON.stringify(file))
  console.log(`${place.name.padEnd(12)} ${events.length} Ekādaśī, ${FROM}–${TO} → ${path}`)
}
