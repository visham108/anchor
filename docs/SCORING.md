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

Rounds above the target are **not** extra score. They are reported as *beyond
the minimum* and shown in gold, the same way the time boxes treat any minimum
exceeded, and they still count toward immersion, runs and badges.

Because japa never fell below 17 rounds in the imported year, every historical
overall score is **3.57 lower** than the old app displayed (25 ÷ 7). The
original values are kept on each day and can be read on hover.

### Morning program

Four sections summing to 100. Not attended scores nothing; attended without a
time scores in full; attended with a time is tiered.

| Section | Tiers |
|---|---|
| Maṅgala Ārati (50) | ≤04:30 → 50 · ≤04:45 → 40 · ≤05:00 → 30 · ≤05:15 → 20 · later → 10 |
| Japa Session (15) | ≤05:15 → 15 · ≤05:45 → 12 · ≤06:15 → 9 · ≤07:15 → 6 · later → 3 |
| Guru Pūjā (20) | ≤07:15 → 20 · ≤07:30 → 15 · ≤08:00 → 10 · later → 5 |
| Śrīmad Bhāgavatam (15) | ≤08:00 → 15 · ≤08:15 → 12 · ≤08:30 → 9 · ≤09:00 → 6 · later → 3 |

**The second change.** The old app's offline fallback tested Guru Pūjā with
`time <= "07:31" && time <= "08:00"`, so an arrival between 07:32 and 08:00
scored 0 rather than 10. Anchor scores it 10. A few imported days therefore read
slightly higher than they did.

### Bloop

Never touches the score. It is a status of its own, with its own statistics and
its own run of bloop-free days.

## Rating bands

| | |
|---|---|
| 100 | Extraordinary — all seven at 100 |
| 90–99.9 | Excellent |
| 70–89.9 | Good Standing |
| 50–69.9 | Consistent |
| below 50 | Needs Improvement |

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
| 📿 Consistent Chanter | 14 | 16 rounds or more |
| 🎧 Śravaṇaṁ Kīrtanam | 15 | Hearing + reading ≥ 120 min |
| 🛡️ Sādhana Soldier | 30 | Anything recorded |
| ☀️ Early Bird | 30 | Awake by 04:30 |
| 🎖️ Sādhana Veteran | 90 | Anything recorded |

Perfect Week is close to unreachable by design — seven consecutive days awake by
04:00 and in bed by 21:30, with an hour each of hearing and reading. It is one
constant in `src/lib/sadhana/badges.ts` if it should ever be relaxed.

## Counting days

The two halves of Anchor count differently, and each screen says which rule it
is using.

- **Sādhana** follows the old app: an unlogged past day counts as zero, today is
  never counted against you, and wake, sleep and japa rounds are reported as
  medians over logged days only — sleep times before noon shifted a day forward
  first, so 00:30 reads as a late night.
- **Time boxes** follow the Timebox spec: tracked days only, today excluded.

One deliberate difference from the old app: it used UTC to decide what "today"
was. Anchor uses your own timezone, so a late evening entry lands on the day it
belongs to.
