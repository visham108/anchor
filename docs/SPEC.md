# Daily Timebox — Rebuild Spec

A personal daily-minimums tracker. Each core activity has a **daily minimum in minutes**. You enter roughly how many minutes you gave each activity for a date, and the app shows what's still open, what went beyond the minimum, and how consistent you've been over any date range.

> **Reference implementation:** `daily-timebox-reference.html` (single self-contained file, ~64 KB) is the exact current build. Use it as the source of truth for behaviour and styling; this spec explains it.

---

## 1. Core principles (decided with the user — keep these)

1. **Durations only, no clock times.** Activities have daily minimums, not scheduled slots.
2. **No timers.** The user types approximate minutes per activity per day. No start/stop.
3. **Targets are minimums.** Meeting = reaching the minimum. Going over is good and is shown as "beyond minimum".
4. **No scores.** No percentage "day score". Show time open, time engaged, met counts ("met on 5 of 7 days") and runs (streaks) only.
5. **Today is excluded from all day-on-day metrics until it's over** (history summary, insights, streaks, averages). Today still shows live in the ring/top card and appears faded ("in progress, not counted yet") in grids and charts.
6. **Japa is tracked as time only** (no round counting).
7. Everything editable in Settings; nothing hard-coded that the user may want to change.

---

## 2. Activities (default boxes)

| id | Name | Description | Category | Work day (min) | Non-work day (min) |
|---|---|---|---|---|---|
| japa | Japa | 17 rounds ≈ 2h 08m | Spiritual | 128 | 128 |
| hear | Hearing | Lectures, kīrtana, kathā | Spiritual | 30 | 60 |
| read | Reading | Śrīla Prabhupāda's books | Spiritual | 30 | 60 |
| shloka | Śloka recitation | Preferably with the children | Spiritual | 20 | 20 |
| study | Professional study | Deep study, phone away | Professional and growth | 120 | 120 |
| pod | Podcasts and webinars | Professional podcasts, webinars, video lessons, articles | Professional and growth | 30 | 30 |
| work | Professional work | Focused work | Professional and growth | 120 | 30 |
| seva | Seva | Serving Guru Mahārāja, Śrīla Prabhupāda and the mission | Spiritual | 30 | 60 |
| idea | Ideation | Thought leadership: ideas for the movement, ventures and business | Professional and growth | 30 | 30 |
| teach | Teaching children | Lessons, one-to-one time | Family | 30 | 30 |
| story | Story time | Stories told or read together (asked from 24 December 2026) | Family | 15 | 15 |
| arati | Ārati and kīrtana | Preferably with the children | Spiritual | 15 | 15 |
| gym | Fitness and yoga | Strength and conditioning | Body | 45 | 45 |

- **Japa on Ekādaśī:** 195 min (26 rounds × 7.5 min). Overrides work/non-work value.
- **Fitness and yoga on a rest day:** 0 (box shows "Rest day", input disabled).
- **Daily totals:** work day 10h 28m · non-work day 10h 28m (the 90 min cut from work moves to hearing, reading, seva) · Ekādaśī 11h 35m.
- Display order = table order above.

### Categories (used everywhere: ring, legend, insights)
| key | Label | Light | Dark |
|---|---|---|---|
| s | Spiritual | `#c8371e` vermilion | `#f0674a` |
| m | Professional and growth | `#a8760e` ochre gold | `#e3b85c` |
| f | Family | `#c4447a` lotus pink | `#ef86ad` |
| b | Body | `#3d6a9a` slate blue | `#86b4e6` |

Each activity's category can be changed in Settings.

---

## 3. Day modes (per date, set in the entry card)

Three labelled segmented controls — the selected option is filled (ink background), the other is muted. Labels sit to the left.

- **Day:** Regular | Ekādaśī → Ekādaśī switches japa to 195 min.
- **Schedule:** Work day | Non-work day → switches every box to its non-work minimum.
- **Fitness and yoga:** Training day | Rest day → rest day sets its minimum to 0.

Defaults: Regular, Work day, Training day. Settings has **"Non-work days by default"** weekday checkboxes (Mon–Sun, none ticked); a date with no explicit choice uses that weekday default. An explicit per-date choice always wins.

---

## 4. Screens and layout

Single page, three bands, max content width 1240px, side gutter `max(5vw,16px)`.

### 4.1 Header band
- Background: soft vertical gradient `--sky2 → --bg` plus a warm radial glow top-right (`--sky3` at 55%), 1px gold hairline bottom border. **No illustration** (user removed the scene).
- Left: **H1 "Daily Timebox"** (Cormorant Garamond 700, `clamp(38px,5.6vw,56px)`); under it a line: `Thursday, 3 December · 4h 20m still open today`.
- Right: **Settings** button (pill, glass, gold border).

### 4.2 Hero: two cards side by side (stack below 860px)
Cards: radius 28px, `--glass` fill, 1px `--glassb` gold border, soft shadow.

**Left card — Day ring (the centrepiece)**
- SVG donut. One arc per active activity, arc length ∝ that day's minimum; small gaps between arcs.
- Track = category colour at 20% opacity; fill = solid category colour proportional to minutes/minimum (capped at 100%).
- Met arcs get a small dot (bg colour) at the arc midpoint.
- **Beyond minimum:** a thin gold arc just outside the activity's arc, length ∝ extra/minimum (capped at the arc length).
- Thin gold inner circle (35% opacity).
- Centre (default): "Still open today" / big open time (e.g. `4h 05m`) / `of 10h 28m minimum · work day` / gold `+1h 10m beyond minimums` if any / tiny hint "Hover or tap a section for details".
- **Hover/tap a section:** others fade to 28%, centre switches to that activity: name (in its colour), minutes done (big), `done · minimum 2h 08m`, and `+22m beyond minimum` (gold) or `38m to go`. Mouse also shows a floating dark tooltip label. Tap again to clear on touch.
- Legend under the ring: Spiritual · Professional and growth · Family · Body · gold dash "Beyond minimum".

**Right card — Entry card**
1. Label "Entry for", then date row: `‹` button, native date input (max = today), `›` button (disabled on today), "Today" button (hidden when on today).
2. The three day-mode controls (section 3).
3. Two big figures side by side:
   - **Total engaged** `6h 40m` / small: `5h 05m toward minimums + 1h 35m beyond`
   - **Still open** `4h 05m` / small: `5 boxes to go` (or "All minimums met" in gold, "Hari bol")
4. If any extra: gold line "Beyond minimums: Japa +22m, Reading +15m".
5. Chips for each unmet activity: dot + name + remaining (e.g. `Japa 1h 20m`). Clicking a chip scrolls to and focuses that activity's minutes input.

### 4.3 "Daily time boxes" (the entry list)
- Header row: H2 "Daily time boxes" + buttons **Fill all to minimum** and **Clear all** (both with Undo).
- Subtitle: `Today: enter roughly how many minutes you gave each box. The times shown are minimums for a work day: 10h 28m in all. Going over is fine.`
- White/charcoal sheet (radius 28px, 1px line border) containing one row per activity:
  - Big hanging duration (Cormorant 30px), e.g. `2h 08m` — the minimum.
  - Name (17px bold, category dot) + description (14px muted).
  - Progress bar (8px): category colour up to the minimum; **overflow shown as a striped gold segment** after a 2px gap, bar rescaled to max(minimum, logged).
  - Status text under bar: `45m of 2h 08m minimum · 1h 23m to go` / `Met · 2h 08m minimum` / `Met · 2h 30m · +22m beyond minimum` (gold).
  - **Minutes input** (number, step 5, max 900, right-aligned, 17px semibold) + "min" suffix. Saves as you type. **Enter jumps to the next input.**
  - **Full** button: raises to the minimum (never lowers a bigger entry). **Clear** button: sets to 0. Both with toast + Undo.
  - Off/rest boxes are dimmed with inputs disabled.
- Phone layout (<640px): duration | name on row 1; bar + status row 2; input + buttons row 3.

### 4.4 "Am I meeting my boxes?" (history)
- Range control: segmented **7 days | 30 days | 90 days | Custom** (Custom shows From/To date inputs, max 365 days). Range choice remembered.
- Subtitle: `24 Nov 2026 to 3 Dec 2026 · 8 of 9 completed days have entries. Today counts once it is over. Tap a day to open its entry.`
- **Summary table** (sheet): columns Box · Each day with entries (mini tick strip, last 60) · Met (`5 of 7`) · Average a day (`1h 52m / 2h 00m`) · Total. Final row after a full-width divider: **All boxes combined** (days every minimum met · average total vs average minimum · total hours). On phone: name on its own line, three stats beneath; tick strip hidden.
- **Day-by-day grid** (sheet, horizontal scroll): rows = activities (sticky name column), columns = days. Cell types:
  - Met: solid category colour; **went beyond:** small gold-ringed dot top-right
  - Partly: colour fills from bottom by %
  - Not done: empty track
  - Off/rest: dashed outline
  - No entries: hairline outline
  - Today: inner gold border, fill faded (in progress)
  - Column widths: ≤10 days flexible with weekday+date labels; ≤31 days date numbers; >31 days 20px columns, labels only on 1st (month name) and Mondays.
  - Click any cell/header → opens that date in the entry card and scrolls to top.
- Key under grid: Minimum met · Went beyond · Partly · Not done · Off or rest day · No entries.

### 4.5 Insights (same date range, completed days only)
Two-column grid of cards (single column <760px). Each card's title **states the finding**.
1. **Where the time went** (full width): one 38px stacked bar split by category + key cards (category, hours, `56% · 3h 21m a day`). Title e.g. "56% of your 11h 56m went to spiritual practice". **Clicking a bar segment or key card** highlights it (others fade) and opens a breakdown beneath: each activity in that category, sorted, with bar, hours, share of category, avg/day. Close button / click again to collapse.
2. **Engaged time each day** (full width, SVG, 280px tall): stacked columns per day by category; gold tick on each column = that day's minimum; hour gridlines on the left. Hover tooltip: date, total engaged (toward + beyond), per-category split. Click column → open that day. Title: "Averaging 8h 12m engaged a day; every minimum met on 3 of 9 days".
3. **Each box against its minimum**: row per activity — name, `avg / min`, bar with a vertical marker at the minimum. Title: "Strongest: Reading. Needs attention: Ideation" (ratio avg/min).
4. **By day of the week** (SVG): 7 columns Mon–Sun, average engaged time, fullest day highlighted, dashed gold line labelled "minimum 10h 28m". Title: "Sat is your fullest day, Wed the lightest".
5. **Runs of days at minimum** (full width): cards for "Every minimum met" (gold border) plus one per activity — current run and best run (with end date). Off/rest days don't break a run; days without entries do. Title: "Longest run: Japa, 9 days in a row".

### 4.6 Footer
Sync status text (e.g. "Saved · syncs across your devices"), a short note about check-ins, and "Turn on desktop alerts" button when relevant.

### 4.7 Settings (modal dialog)
- Per activity row: **On** checkbox · name · **Category** select · **Work day** minutes · **Non-work** minutes. (Phone: stacked per activity with small labels.)
- Japa on Ekādaśī (min), Check-in every (Off/1/2/3/4 hours), Quiet from / Quiet until (time inputs, default 22:00–05:00).
- Non-work days by default: weekday checkboxes.
- Buttons: **Clear this day's entries** (two-tap confirm, Undo), **Restore default boxes** (Undo), Cancel, Save.

### 4.8 Toast
Bottom-centre dark pill, 7–9s, optional **Undo** in saffron.

---

## 5. Reminders / check-ins

> **Not in Anchor.** Anchor does not send check-ins, so it offers no setting
> for them; a Daily Timebox file's check-in and quiet-hour settings are not
> brought in. What follows describes the old app.

- Every N hours (default 3) while the app is open, outside quiet hours: chime (two-tone Web Audio bell) + toast + system notification: `4h 05m still open today. Japa 1h 20m, Study 2h, …`.
- Needs a real push mechanism in the rebuild (see §8).

---

## 6. Data model

```js
// config (one record)
{
  acts: { [id]: { on: bool, g: 's'|'m'|'f'|'b', min: number, minOff: number } }, // overrides only
  japaEk: 195,
  every: 3,              // check-in hours, 0 = off
  qf: '22:00', qt: '05:00',
  offDays: [0,6]         // weekdays that default to non-work (0 = Sun)
}

// one record per date, key 'YYYY-MM-DD'
{
  date: '2026-12-03',
  type: 'reg' | 'ek',    // Ekādaśī
  off: true|false,       // optional; absent = use offDays default
  gymOff: bool,          // rest day
  log: { [activityId]: seconds }   // stored in seconds, shown/entered in minutes
}
```

Key derived functions (all in the reference file):
- `target(a, day)` → 0 if off/rest; japaEk on Ekādaśī; else `minOff` on non-work days, `min` otherwise.
- `mins`, `prog` (capped 1), `met` (mins ≥ target), `budget` (sum of targets), `open` (sum of remaining), `extra` (sum beyond), `toward` (sum of min(mins, target)), `logged` (total engaged).
- A day is **tracked** if any log > 0. Metrics use tracked days in range **excluding today**.

---

## 7. Visual design tokens

**Fonts (Google Fonts)**
- Display: **Cormorant Garamond** 600/700 — H1, H2, card titles, hanging durations.
- Text/UI/numbers: **Inter** 400/500/600/700 — everything else, incl. big figures (700, letter-spacing −0.035em, tabular numbers).

**Theme:** follows device light/dark (CSS `light-dark()`); both must look equally premium. Palette: **sandstone & vermilion** (user rejected purple, green/teal and maroon).

| Token | Light | Dark | Use |
|---|---|---|---|
| --bg | `#fbf7f0` ivory | `#141110` warm charcoal | page |
| --ink | `#2a1a10` | `#f4ead9` | text |
| --mute | `#7a6350` | `#b9a792` | secondary text |
| --panel | `#fffdf9` | `#1b1613` | sheets, dialog |
| --glass | `rgba(255,253,249,.88)` | `rgba(30,24,20,.82)` | hero cards, pills |
| --glassb | `rgba(184,137,43,.38)` | `rgba(214,168,73,.32)` | gold card borders |
| --line | `rgba(150,108,24,.2)` | `rgba(214,168,73,.2)` | hairlines |
| --track | `rgba(42,26,16,.08)` | `rgba(244,234,217,.08)` | empty bars |
| --gold | `#a87a1c` | `#e0b45a` | beyond-minimum, today, accents |
| --saf | `#e0482a` | same | toast undo, flag |
| --sky2 | `#efe2cf` | `#1d1714` | header gradient |
| --sky3 | `#e8c697` | `#3a261a` | header glow |
| Primary button | gradient `#dc4a2c → #b32d16`, white text | same | Start/Save |

**Shape & spacing:** pills (999px) for buttons/segments, 28px card radius, 44px min touch targets, 16px inputs, band padding `clamp(24px,3.5vw,48px)`.

**Icon:** hourglass — gold frame & glass outline, vermilion sand, warm charcoal rounded-square background (`#2a201a → #140f0c`). SVG favicon + 256px PNG app icon are drawn in the reference file.

---

## 8. What changes when moving off Claude artifacts

The current build relies on Claude-only APIs (`window.claude.use(...)`). Replace them:

| Current (Claude) | Rebuild suggestion |
|---|---|
| `db` capability (cloud docs `config/main`, `days/<date>`, live sync) | localStorage first; for cross-device sync add Supabase or Firebase (same two collections) |
| `desktop` capability: system notifications, menu-bar/tray "4h 05m open", dock icon | **PWA**: manifest + service worker (installable on phone/desktop, offline), Notifications API / Web Push for check-ins |
| Hosting at claude.ai link | GitHub Pages / Vercel / Netlify from the repo |
| Artifact sandbox limits (no `alert`, no service workers) | No longer apply |

Also worth adding in the rebuild: **JSON export/import** of all data (so the existing history can be carried over).

---

## 9. Suggested repo structure
```
daily-timebox/
  index.html
  src/ (app.js, data.js, charts.js, styles.css)
  public/ (manifest.webmanifest, icons/, sw.js)
  README.md
  SPEC.md   ← this file
```

---

## 10. Where the build departs from this spec

This file is the specification Anchor was built from, kept as written. The
build differs from it in the places below, each for a reason. Where the two
disagree, the build is what ships and this section is why.

**Japa: 120 minutes, not 128.** The spec sets the box at 17 rounds while the
score reaches 100 at 16. Two numbers for one vow meant chanting your rounds
left the box visibly short. The box is now 16 rounds × 7.5 minutes, so filling
it and scoring it are the same act. Ekādaśī follows the same rule: 25 rounds,
188 minutes, not 26 and 195.

**A fifth category: Projects.** The original four had nowhere to put building
something of your own — Professional work is the job, Professional study is
input, and Ideation is explicitly the thinking about ventures rather than the
making of them. Projects (`p`, `#7c349e` light / `#ad62c3` dark) holds one box,
Project work, at 30 minutes on any kind of day.

**The whole visual language was replaced, twice.** The spec's
sandstone-and-vermilion scheme read as templated. Its first replacement,
"pre-dawn and brass" in Charis SIL and Source Sans 3, was rejected in use as
plain, badly aligned and a stack of boxes to fill. What ships now was drawn
from the subject rather than from a palette of the moment:

- *Colour: śyāma and pīta.* The rain-cloud indigo of the dark Lord is the
  ground (`#0a0f1e` dark, porcelain `#f3f4f8` light, never cream), and the
  gold of his silk is light: it marks what is complete or beyond, focus, and
  the head bead, and is never a background. Gold text reads at 8.3–9.8:1 on
  the dark surfaces and 4.8–5.3:1 on the light ones; muted text at 5.4:1 or
  better on all of them.
- *Type.* Cormorant Garamond for dates, headings and every number worth
  reading from across a room, always with lining figures (its default figures
  are old-style); Inter for everything read closely or touched. Both carry the
  full IAST set (ṅ ṁ ṇ ṛ ṣ ḍ), both are self-hosted and precached, and
  `font-src` stays `'self'` alone.
- *The mark.* An anchor whose arms are a strand of japa beads and whose ring is
  the head bead, drawn in two optical sizes: nine beads from 64px up, seven
  below.
- *One memorable thing.* The day is a ring with a section for each box, sized
  by its minimum, that fills as time is given. Its percentage is the share of
  the time asked, on Home and Today alike. Everything around it stays quiet.
- *Entries are gestures.* Tap a bead on the japa strand, light a lamp for each
  part of the morning program, draw a box's thread out to its knot. Each has a
  number field beside it, which is what a keyboard or a screen reader uses.
- *Shape.* Cards and bars take 12px corners and what sits inside them 8px;
  only rings and what is pressed are round. Every fold points down when closed
  and up when open.
- *A list is a ledger.* The boxes are rows, not cards: name, thread, number
  with less and more beside it, standing. Every thread puts its minimum two thirds of the way along,
  so the knots stand in one column down the page and a glance shows which
  threads reach it. Settings is one long document with its contents kept
  beside it, divided by hairlines rather than boxed.

**The category colours moved again, for the new grounds.** Saffron, lapis,
kumkum, tulasī and amethyst, searched rather than picked. On all four
surfaces, every one of the ten pairs clears simulated protanopia and
deuteranopia at ΔE 9.0 against a target of 8, clears the normal-vision floor at
16.0 against 15, and clears 3:1 against its surface. Tritan separation is low
(4.6 dark, 5.4 light); every category also carries its name in text, which is
the condition that makes that acceptable.

**Today was restructured.** The heading is the date, because that is what the
page is about. Beside the ring, one statement gives the day's state at display
size. Under it come the immersion card, the sādhana cards (wake and bed, japa,
morning program, score) and the boxes under their five categories. Every card
and category starts folded, with a line that says where it stands. A met box keeps its place rather than disappearing.

**A day can be marked as entered.** The circle beside the lock is ticked by hand
once everything for the day is in, on a locked day too. It says only that:
nothing is scored by it and it does not lock the day. Home ticks the marked
days in the week.

**The morning program keeps no clock times.** Each part is attended or not, and
the program as a whole keeps one figure: the total minutes spent there. An old
record that held arrival times reads them as attended. Maṅgala Ārati still
fills the Ārati box when ticked. The total is a record: it is neither scored
nor counted as immersion.

**Daily totals follow from the above.** Work day and non-work day 11h 05m,
Ekādaśī 12h 13m, with Story time counted — where the spec says 10h 28m and
11h 35m. Before Story time began, on 24 December 2026, they were 15 minutes
less.

**No score above 100.** The spec allowed japa to carry a day past 100 on a big
morning. It is capped, and rounds beyond the target are shown in gold as
"beyond" rather than folded into the score. Every historical overall score
reads 3.57 lower than it would have under the uncapped rule.

**Immersion counts every spiritual box.** It used to read japa rounds,
hearing, reading and sevā only, so ārati, kīrtana and śloka recitation were
sādhana that the sādhana figure ignored. It now sums every enabled box in the
Spiritual category — read from the category, so a spiritual box added later
counts from the day it is made — with japa still taken from its rounds rather
than its box, to avoid counting it twice.

**The morning program is scored, not counted as immersion.** The japa chanted
at the program is already counted by the round, so adding the program's time
would count it twice. The old app's 45-minute allowances for Maṅgala Ārati and
Guru Pūjā go with it, so an imported day on which either was attended reads
3.1 points lower for each. Every other imported day reproduces its old
percentage exactly, because the old export has no ārati or śloka column and
those boxes are empty on that history.

**Notes can be spoken.** The spec has no dictation. The journal, an entry
being rewritten and the day's note each have a Speak button, which writes into
the note through the browser's own speech recognition (the Web Speech API), in
Indian English, at the caret, and capitalised where a sentence starts.
Punctuation is spoken: "comma", "full stop", "question mark", "exclamation
mark", "colon", "semicolon", "new line" and "new paragraph". "Hashtag" files the
next word as a tag, as typing # does. "Period" is left as a word on purpose:
in Indian English the mark is a full stop, and "a difficult period" is the
likelier meaning. Words still settling are shown beneath the note in italic,
and saving keeps them. Listening carries on through the pauses after which
browsers end a run, and stops after three runs in a row that hear nothing, when
the page is hidden, or when the note is saved. Where the browser has no
recogniser, as in Firefox, there is no button. Chrome sends the audio to Google
to be recognised, which the privacy page says.

**Storage.** §8 suggests localStorage. The build uses IndexedDB on the device
and Supabase Postgres for an account, with the device kept as a mirror so a
signed-in Anchor still opens on a plane.
