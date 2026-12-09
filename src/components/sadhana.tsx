import type { Config, Day, MorningProgram } from '../lib/types'
import { PROGRAM_MINUTES_MAX } from '../lib/types'
import { hm, isTime } from '../lib/date'
import { japaRoundTarget } from '../lib/day'
import {
  PROGRAM_SECTIONS, barometerTier, programBreakdown,
  scoreSleep, scoreWake, type DayScore, type ScoreComponent,
} from '../lib/sadhana/scoring'
import { immersionBase, immersionPct, sadhanaMinutes, type ImmersionInputs } from '../lib/sadhana/immersion'
import { Stepper } from './ui'

const COMPONENT_LABELS: Record<ScoreComponent, string> = {
  wake: 'Wake-up',
  sleep: 'In bed',
  hearing: 'Hearing',
  reading: 'Reading',
  seva: 'Sevā',
  japa: 'Japa',
  morningProgram: 'Morning program',
}

/* ────────────────────────────── icons ────────────────────────────── */

function Sunrise() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="ico">
      <path d="M3 17.5h18" />
      <path d="M7 17.5a5 5 0 0 1 10 0" />
      <path d="M12 6.5v2.4M5.6 10.6l1.6 1.6M18.4 10.6l-1.6 1.6" />
    </svg>
  )
}

function Moon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="ico">
      <path d="M17.8 15.2A7 7 0 0 1 9 6.2a7 7 0 1 0 8.8 9z" />
    </svg>
  )
}

/** A clay lamp. Lit, the flame is gold; unlit, it is only an outline. */
function Diya({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={lit ? 'diya lit' : 'diya'}>
      {lit && <circle cx="20" cy="14" r="11" className="halo" />}
      <path className="flame" d="M20 5.5c3.2 4 4.6 6.6 4.6 9a4.6 4.6 0 0 1-9.2 0c0-2.4 1.4-5 4.6-9z" />
      <path className="bowl" d="M7 24.5h26c-1.2 5.2-6.4 8.5-13 8.5S8.2 29.7 7 24.5z" />
      <path className="wick" d="M20 19.6v4.9" />
    </svg>
  )
}

/* ─────────────────────────── wake and bed ─────────────────────────── */

/** A time, with its score drawn as a ring around the sun or the moon. */
function TimeDial({
  id, label, value, score, icon, onChange,
}: {
  id: string
  label: string
  value: string | null
  score: number | null
  icon: 'sun' | 'moon'
  onChange: (v: string | null) => void
}) {
  const circ = 2 * Math.PI * 21
  const share = score == null ? 0 : Math.max(0, Math.min(100, score)) / 100
  return (
    <div className={`dial ${icon}`}>
      <span className="dialRing" aria-hidden="true">
        <svg viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="21" className="track" />
          {share > 0 && (
            <circle
              cx="24" cy="24" r="21" className="fill"
              strokeDasharray={`${(share * circ).toFixed(2)} ${circ.toFixed(2)}`}
              transform="rotate(-90 24 24)"
            />
          )}
        </svg>
        {icon === 'sun' ? <Sunrise /> : <Moon />}
      </span>
      <div className="dialText">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          type="time"
          value={value ?? ''}
          onChange={(e) => {
            const v = e.target.value
            onChange(isTime(v) ? v : null)
          }}
        />
        <span className="hint">{score == null ? 'Not recorded' : `Scores ${score}`}</span>
      </div>
    </div>
  )
}

export function WakeAndBed({ day, onChange }: { day: Day; onChange: (change: (d: Day) => Day) => void }) {
  return (
    <div className="dials">
      <TimeDial
        id="wake"
        label="Woke at"
        icon="sun"
        value={day.wakeAt}
        score={scoreWake(day.wakeAt)}
        onChange={(v) => onChange((d) => ({ ...d, wakeAt: v }))}
      />
      <TimeDial
        id="sleep"
        label="In bed at"
        icon="moon"
        value={day.sleepAt}
        score={scoreSleep(day.sleepAt)}
        onChange={(v) => onChange((d) => ({ ...d, sleepAt: v }))}
      />
    </div>
  )
}

/* ─────────────────────────────── japa ─────────────────────────────── */

/**
 * The rounds, as a strand of beads. Touch a bead to say you have chanted that
 * many; touch the last lit bead again to take one back. The number field is
 * the same answer for anyone who would rather type it, and the only one a
 * screen reader needs.
 */
export function JapaStrand({ day, config, onChange }: {
  day: Day
  config: Config
  onChange: (change: (d: Day) => Day) => void
}) {
  const goal = japaRoundTarget(day, config)
  const rounds = day.japaRounds ?? 0
  const beyond = Math.max(0, rounds - goal)

  function set(r: number | null) {
    if (r == null) {
      onChange((d) => ({ ...d, japaRounds: null }))
      return
    }
    const n = Math.max(0, Math.min(200, Math.round(r)))
    // Rounds set the japa box's minutes too, at the configured rate. Minutes
    // can then be adjusted on their own for a slower day.
    const minutes = Math.round(n * config.minutesPerRound)
    onChange((d) => ({ ...d, japaRounds: n, log: { ...d.log, japa: minutes * 60 } }))
  }

  const status = day.japaRounds == null
    ? `Full marks at ${goal}`
    : beyond > 0
      ? `Full marks, and ${beyond} beyond`
      : rounds >= goal
        ? 'Full marks'
        : `${goal - rounds} to go of ${goal}`

  return (
    <div className="japa">
      <div className="japaHead">
        <label htmlFor="rounds">Japa rounds</label>
        <span className={beyond > 0 ? 'hint gold' : 'hint'}>{status}</span>
      </div>
      <div className="strand" aria-hidden="true" style={{ ['--n' as string]: goal }}>
        {Array.from({ length: goal }, (_, i) => (
          <span
            key={i}
            className={i < rounds ? 'b on' : 'b'}
            onClick={() => set(rounds === i + 1 ? i : i + 1)}
          />
        ))}
      </div>
      <div className="japaEntry">
        <Stepper
          id="rounds"
          label="Japa rounds"
          lessLabel="One round fewer"
          moreLabel="One round more"
          step={1}
          max={200}
          value={day.japaRounds}
          onChange={set}
        />
        <span className="of">of {goal}{day.type === 'ek' ? ' on Ekādaśī' : ''}</span>
      </div>
    </div>
  )
}

/* ────────────────────────── morning program ───────────────────────── */

/**
 * Four lamps, one for each part of the morning program, and the time spent
 * there in all. Attending a part scores it in full. The minutes are a record
 * and nothing more: they are not scored, and immersion leaves them out because
 * the japa chanted at the program is already counted by the round.
 */
export function MorningProgramLamps({
  program, onChange, blooped, bloopNote, onBloop,
}: {
  program: MorningProgram
  onChange: (next: MorningProgram) => void
  blooped: boolean
  bloopNote: string
  onBloop: (blooped: boolean, note: string) => void
}) {
  const rows = programBreakdown(program)
  const got = rows.reduce((s, r) => s + r.points, 0)

  return (
    <div className="program">
      <div className="progHead">
        <h3>Morning program</h3>
        <span className="den" aria-label={`${got} of 100 points`}>
          {got}<span>/100</span>
        </span>
      </div>

      <div className="lamps">
        {PROGRAM_SECTIONS.map((spec) => {
          const on = Boolean(program[spec.key])
          return (
            <button
              key={spec.key}
              type="button"
              className="lamp"
              aria-pressed={on}
              onClick={() => onChange({ ...program, [spec.key]: !on })}
            >
              <Diya lit={on} />
              <span className="nm">{spec.label}</span>
              <span className="pts">{spec.max}<span className="sr"> points</span></span>
            </button>
          )
        })}
      </div>

      <div className="progFoot">
        <div className="progTime">
          <label htmlFor="program-minutes">Time at the program</label>
          <Stepper
            id="program-minutes"
            label="Morning program minutes"
            lessLabel="Five minutes fewer"
            moreLabel="Five minutes more"
            step={5}
            max={PROGRAM_MINUTES_MAX}
            unit="min"
            value={program.minutes}
            onChange={(n) => onChange({ ...program, minutes: n && n > 0 ? n : null })}
          />
          <span className="hint">Recorded, not scored. Immersion counts japa from your rounds.</span>
        </div>
        <div className="bloop">
          <button
            type="button"
            className="quiet"
            aria-pressed={blooped}
            onClick={() => onBloop(!blooped, blooped ? '' : bloopNote)}
          >
            {blooped ? 'Blooped' : 'Mark a bloop'}
          </button>
          <span className="hint">Counted on its own, never in the score.</span>
        </div>
      </div>
      {blooped && (
        <label className="bloopNote">
          <span className="hint">A note, if it helps</span>
          <input
            className="inp"
            value={bloopNote}
            onChange={(e) => onBloop(true, e.target.value)}
            placeholder="What led to it"
          />
        </label>
      )}
    </div>
  )
}

/* ─────────────────────────── score, immersion ─────────────────────── */

/** Today's sādhana score, with every component visible rather than hidden. */
export function ScoreCard({ score }: { score: DayScore }) {
  const tier = barometerTier(score.overall)
  const rows = (Object.keys(COMPONENT_LABELS) as ScoreComponent[]).map((k) => ({
    key: k,
    label: COMPONENT_LABELS[k],
    value: score.components[k],
  }))

  return (
    <section className="score" aria-label="Sādhana score">
      <div className="scoreTop">
        <span className="n">{score.overall == null ? '—' : score.overall.toFixed(1)}</span>
        <span className="t">{tier ?? 'Nothing recorded yet'}</span>
      </div>
      <div className="bars">
        {rows.map((r) => (
          <div key={r.key} className={r.value == null ? 'r absent' : 'r'}>
            <span>{r.label}</span>
            <div className="t2">
              {r.value != null && r.value > 0 && <i style={{ width: `${r.value}%` }} />}
            </div>
            <b>{r.value == null ? '—' : r.value}</b>
          </div>
        ))}
      </div>
      {score.beyondRounds > 0 && (
        <p className="gold">{score.beyondRounds} rounds beyond the minimum</p>
      )}
      {score.missing.length > 0 && (
        <p className="hint">Left out of the mean: {score.missing.map((k) => COMPONENT_LABELS[k]).join(', ')}</p>
      )}
    </section>
  )
}

/** The share of the day given to sādhana, as an arc. */
export function Immersion({ day, config, spiritual }: {
  day: Day
  config: Config
  /** Minutes in every spiritual box but japa, which is counted from rounds. */
  spiritual: number
}) {
  const input: ImmersionInputs = {
    japaRounds: day.japaRounds,
    spiritualMinutes: spiritual,
    minutesPerRound: config.minutesPerRound,
  }
  const pct = immersionPct(input, immersionBase(day, config))
  const given = sadhanaMinutes(input)
  const circ = 2 * Math.PI * 26
  const base = config.immersionBasis === 'waking' ? 'the hours you were awake' : 'the whole day'

  return (
    <div
      className="immersion"
      title={`Japa from its rounds and the minutes in every other spiritual box, as a share of ${base}. The morning program counts towards the score instead.`}
    >
      <span className="immArc" aria-hidden="true">
        <svg viewBox="0 0 60 60">
          <circle cx="30" cy="30" r="26" className="track" />
          {pct > 0 && (
            <circle
              cx="30" cy="30" r="26" className="fill"
              strokeDasharray={`${Math.max(1.5, (Math.min(100, pct) / 100) * circ).toFixed(2)} ${circ.toFixed(2)}`}
              transform="rotate(-90 30 30)"
            />
          )}
        </svg>
      </span>
      <div>
        <span className="lab">Immersion</span>
        <span className="v">{pct.toFixed(1)}%</span>
        <span className="hint">{hm(given)} of the day given to sādhana</span>
      </div>
    </div>
  )
}
