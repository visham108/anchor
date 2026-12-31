# Scoring in Anchor

Every rule here is carried over from the Sādhana tracker, with two deliberate
changes, and is verified by replaying all 341 exported days
(`tests/unit/sadhana-replay.test.ts`).

## The seven categories

Each scores 0–100. The overall score is the **arithmetic mean of the components
that are known**; a missing input is recorded as missing and leaves the
denominator rather than scoring zero. **Nothing exceeds 100.**

### Wake-up time
| | |
|---|---|
| before 01:00 | 0 |
| 01:00–04:00 | 100 |
| 04:01–04:30 | 80 |
| 04:31–05:00 | 60 |
| 05:01–06:00 | 40 |
| 06:01–07:00 | 20 |
| 07:01 onward | 0 |

### Going to bed
| | |
|---|---|
| before 19:00 | 0 |
| 19:00–21:30 | 100 |
| 21:31–22:00 | 80 |
| 22:01–22:30 | 60 |
| 22:31–23:00 | 40 |
| 23:01–23:59 | 20 |
| 00:00 onward | 0 |

### Hearing, and reading
One scale for both: 60+ → 100 · 45–59 → 80 · 30–44 → 60 · 15–29 → 40 · 1–14 → 20 · 0 → 0.

### Sevā
Depends on the devotee type set in Settings.

| | Temple full-time | Gṛhastha working |
|---|---|---|
| 100 | 360+ min | 60+ min |
| 80 | 240–359 | 45–59 |
| 60 | 120–239 | 30–44 |
| 40 | 60–119 | 15–29 |
| 20 | 1–59 | 1–14 |
| 0 | 0 | 0 |

### Japa — the first change

Japa used to reach 125 at 17–24 rounds and 150 at 25 or more, which is how the
old overall score could climb past 100. It now reaches **100 at the day's round
target** and stops.

| | Regular day | Ekādaśī |
|---|---|---|
| 100 | 16+ rounds | 25+ rounds |
| 50 | 8–15 | 13–24 |
| 25 | 4–7 | 7–12 |
| 10 | 1–3 | 1–6 |
| 0 | 0 | 0 |

The tiers are held as fractions of the target — full, half, a quarter, any —
which reproduces the original table exactly on a regular day and scales to
Ekādaśī without a cliff.

The targets are the ones set in Settings, 16 and 25 unless changed.

Rounds above the target are **not** extra score. They are reported as *beyond
the minimum* and shown in gold, the same way the time boxes treat any minimum
exceeded, and they still count toward immersion, runs and badges.

Because japa never fell below 17 rounds in the imported year, every historical
overall score is **3.57 lower** than the old app displayed (25 ÷ 7). The
original values are kept with each imported day.

### Morning program

Four parts summing to 100. A part attended scores in full, and one not
attended scores nothing.

| Part | Points |
|---|---|
| Maṅgala Ārati | 50 |
| Japa session | 15 |
| Guru Pūjā | 20 |
| Śrīmad Bhāgavatam | 15 |

**The second change.** The old app scored each part by the time you arrived.
Anchor keeps no arrival times: an old record that held one reads as attended,
so a day of late arrivals scores higher than it did there.

### Bloop

Never touches the score. It is a status of its own, with its own statistics and
its own run of bloop-free days.

Home, Catch up and the Sādhana view say where it stands now: the days since the
last bloop, or the bloops on days in a row. Today is still open, so a run of two
days or more that reached yesterday stands until today is marked as entered
without one. A day not filled in is not a bloop.

## Rating bands

| | |
|---|---|
| 100 | Extraordinary — all seven at 100 |
| 90–99.9 | Excellent |
| 70–89.9 | Good Standing |
| 50–69.9 | Consistent |
| below 50 | Rebuilding |

## Immersion

```
sādhana minutes = rounds × 7.5
                + the minutes in every other spiritual box
                  (hearing, reading, śloka, sevā, ārati and kīrtana,
                   and any spiritual box added later)

immersion % = sādhana minutes ÷ 1440 × 100
```

Japa is taken from its rounds, never from its box, which holds the same time.

The morning program is not part of it. Its four parts are scored, and the time
spent there is kept as a record, but the japa chanted during the program is
already counted by the round, so counting the program's time as well would
count that time twice. The old app added 45 minutes each for Maṅgala Ārati and
Guru Pūjā; Anchor drops those allowances too, so an imported day on which
either was attended reads 3.1 points lower for each than the old app showed.
Ticking Maṅgala Ārati fills the Ārati box, and that box counts like any other.

Settings can change the denominator from the full day to waking hours.

## Badges

Eight, each needing a run of consecutive days. A gap in the dates breaks a run,
and so does a day that does not qualify. A badge is won once per unbroken run,
not once a day, and can be won again after the run breaks and a new one
completes. A run counts as live while the latest entry is within two days.

| Badge | Days | Qualifies when |
|---|---|---|
| 🌅 Brahma Muhūrta Sādhaka | 7 | Morning program = 100 |
| 🌟 Perfect Week | 7 | All seven categories at 100 |
| 🙏 Sevā Superstar | 10 | Sevā at the full-marks level for the devotee type |
| 📿 Consistent Chanter | 14 | The daily rounds set in Settings, 16 unless changed, on Ekādaśī too |
| 🎧 Śravaṇaṁ Kīrtanam | 15 | Hearing + reading ≥ 120 min |
| 🛡️ Sādhana Soldier | 30 | Anything recorded |
| ☀️ Early Bird | 30 | Awake by 04:30 |
| 🎖️ Sādhana Veteran | 90 | Anything recorded |

Perfect Week is close to unreachable by design — seven consecutive days awake by
04:00 and in bed by 21:30, with an hour each of hearing and reading. It is one
constant in `src/lib/sadhana/badges.ts` if it should ever be relaxed.

## Counting days

"The last n days" means the same everywhere: n finished days, up to yesterday.
Today is shown beside them and never counted.

An average can treat a day that was not filled in as zero or leave it out. Each
screen says which it does.

- **Home** counts it as zero, for every figure under *At a glance*, *Immersion*
  and *Where the day goes*. A box named as new is averaged, and any box's
  minimum asked for, from the first day it ever held time.
- **Sādhana** counts it as zero, as the old app did, and wake, sleep and japa rounds are reported as
  medians over logged days only — sleep times before noon shifted a day forward
  first, so 00:30 reads as a late night.
- **Day** counts it as zero too, so its time given, sādhana and shares are
  Home's. Only the *typical day* is the middle of the days filled in.
- **Catch up** asks every past day for its minimum, from the first day a box
  held time, filled in or not. Days missed in a row are counted back as far as
  they go, even past the start of the range; a day with any time is not missed.

Runs — japa, bloops, and each habit's — are followed back through the whole
record, whatever range is on screen.

A night is a bedtime and the next waking, 2 to 14 hours apart; anything else is
taken for a slip in the entry and left out everywhere. Home shows the middle
night, and Insights the average one.

Time done in two boxes at once counts in full in each, and once in the time
given. Sādhana is never more than the time given.

A minimum is met by the whole minute on both sides, everywhere: 25 rounds are
187.5 minutes, read as 188, which is what Ekādaśī asks.

One deliberate difference from the old app: it used UTC to decide what "today"
was. Anchor uses your own timezone, so a late evening entry lands on the day it
belongs to.
