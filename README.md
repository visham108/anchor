# Anchor

Daily minimums, sādhana and journal, in one place.

Anchor replaces three separate things: the Daily Timebox artifact, a standalone
sādhana tracker, and a journal that never existed. It records how long was
given to each daily minimum, the sādhana specifics a time box cannot hold
(wake, sleep, japa rounds, morning program), and free-form notes — then reads
all three together.

## Running it

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

Anchor runs with no account at all, keeping everything on the device, which is
also how the end-to-end tests run it. Signing in with Google adds sync. Notes
can be spoken where the browser has speech recognition; `public/privacy.html`
says where each kind of data goes.

## Layout

| Path | Holds |
|---|---|
| `src/lib/` | Pure logic — scoring, badges, the calendar, importers. No React. |
| `src/pages/`, `src/components/` | The interface. |
| `src/state/` | The in-memory store and toasts. |
| `supabase/migrations/` | The schema. Every change is a new timestamped file. |
| `tests/unit/` | Vitest over `src/lib/`. |
| `tests/fixtures/` | Made-up samples in the shape of the two previous apps' exports. |
| `docs/SPEC.md` | The behaviour contract carried over from Daily Timebox. |
| `docs/SCORING.md` | Every sādhana scoring rule, written out. |

## A note on scores

Nothing scores above 100. Japa reaches full marks at the day's round target —
16 normally, 25 on Ekādaśī — and rounds beyond that are shown in gold as
"beyond the minimum" rather than inflating the score. History imported from the
old tracker is rescored under this rule so every year sits on one comparable
line; the original values are kept alongside, untouched.
