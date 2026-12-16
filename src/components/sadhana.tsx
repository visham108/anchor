import { useId } from 'react'
import type { Config, Day, MorningProgram } from '../lib/types'
import { hm, isTime } from '../lib/date'
import { japaRoundTarget, withJapaRounds } from '../lib/day'
import {
  PROGRAM_SECTIONS, barometerTier, programBreakdown,
  scoreSleep, scoreWake, type DayScore, type ScoreComponent,
} from '../lib/sadhana/scoring'
import { immersionBase, immersionPct, sadhanaMinutes, sadhanaShare, type ImmersionInputs } from '../lib/sadhana/immersion'
import { Stepper } from './ui'
import { japaStatus } from '../lib/sadhana/summaries'
import { plural } from '../lib/plural'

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
  id, label, value, score, icon, onChange, suggested,
}: {
  id: string
  label: string
  value: string | null
  score: number | null
  icon: 'sun' | 'moon'
  onChange: (v: string | null) => void
  /** The usual time, shown in the empty field until it is kept or changed. */
  suggested?: string | null
}) {
  const circ = 2 * Math.PI * 21
  const share = score == null ? 0 : Math.max(0, Math.min(100, score)) / 100
  const offer = value == null && suggested ? suggested : null
  const hintId = `${id}-hint`
  return (
    <div className={offer ? `dial ${icon} offered` : `dial ${icon}`}>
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
          className={offer ? 'suggested' : undefined}
          value={value ?? offer ?? ''}
          aria-describedby={offer ? hintId : undefined}
          onChange={(e) => {
            const v = e.target.value
            onChange(isTime(v) ? v : null)
          }}
        />
        {offer ? (
          <span className="offer">
            <span className="hint" id={hintId}>Your usual, not saved</span>
            <button type="button" className="go mini" aria-label={`Keep ${offer} as your ${icon === 'sun' ? 'wake-up time' : 'bedtime'}`} onClick={() => onChange(offer)}>
              Keep
            </button>
          </span>
        ) : (
          <span className="hint">{score == null ? 'Not recorded' : `Scores ${score}`}</span>
        )}
      </div>
    </div>
  )
}

/**
 * Waking and bedtime. The bedtime shown can belong to another date: before
 * noon on today's page it is last night's, which is filed on the day that
 * night ended, not on the morning after it.
 */
export function WakeAndBed({ day, onChange, bed, usual }: {
  day: Day
  onChange: (change: (d: Day) => Day) => void
  bed?: { label: string; day: Day; onChange: (change: (d: Day) => Day) => void }
  /** Usual times to offer in empty fields; kept only when asked. */
  usual?: { wake: string | null; bed: string | null }
}) {
  const bedDay = bed?.day ?? day
  const bedChange = bed?.onChange ?? onChange
  return (
    <div className="dials">
      <TimeDial
        id="wake"
        label="Woke at"
        icon="sun"
        value={day.wakeAt}
        score={scoreWake(day.wakeAt)}
        suggested={usual?.wake}
        onChange={(v) => onChange((d) => ({ ...d, wakeAt: v }))}
      />
      <TimeDial
        id="sleep"
        label={bed?.label ?? 'In bed at'}
        icon="moon"
        value={bedDay.sleepAt}
        score={scoreSleep(bedDay.sleepAt)}
        suggested={usual?.bed}
        onChange={(v) => bedChange((d) => ({ ...d, sleepAt: v }))}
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
export function JapaStrand({ day, config, onChange, usual }: {
  day: Day
  config: Config
  onChange: (change: (d: Day) => Day) => void
  /** The usual rounds, offered while none are recorded; kept only when asked. */
  usual?: number | null
}) {
  const goal = japaRoundTarget(day, config)
  const rounds = day.japaRounds ?? 0
  const beyond = Math.max(0, rounds - goal)
  const offer = day.japaRounds == null && usual != null && usual > 0 ? usual : null

  // Rounds set the japa box to the same time at the configured pace, and the
  // box, given minutes, sets the rounds: the two never disagree.
  function set(r: number | null) {
    onChange((d) => withJapaRounds(d, r, config))
  }

  const status = japaStatus(day, config)

  return (
    <div className="japa">
      <p className={beyond > 0 ? 'japaHead hint gold' : 'japaHead hint'}>{status}</p>
      <div className="strand" aria-hidden="true" style={{ ['--n' as string]: goal }}>
        {Array.from({ length: goal }, (_, i) => (
          <span
            key={i}
            className={i < rounds ? 'b on' : offer != null && i < offer ? 'b ghost' : 'b'}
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
          placeholder={offer != null ? String(offer) : undefined}
          onChange={set}
        />
        <span className="of">of {goal}{day.type === 'ek' ? ' on Ekādaśī' : ''}</span>
        {offer != null && (
          <span className="offer">
            <span className="hint">Your usual, not saved</span>
            <button type="button" className="go mini" aria-label={`Keep ${offer} ${offer === 1 ? 'round' : 'rounds'}`} onClick={() => set(offer)}>
              Keep
            </button>
          </span>
        )}
      </div>
    </div>
  )
}

/* ────────────────────────── morning program ───────────────────────── */

/**
 * Four lamps, one for each part of the morning program. Attending a part
 * scores it in full. The time spent there is not asked for for now: a figure
 * already stored is kept, and shows again if the field comes back.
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
  const hintId = useId()
  const rows = programBreakdown(program)
  const got = rows.reduce((s, r) => s + r.points, 0)

  return (
    <div className="program">
      <div className="progHead">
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
        <div className="bloop">
          <button
            type="button"
            role="switch"
            className="bloopSwitch"
            aria-checked={blooped}
            aria-describedby={hintId}
            onClick={() => onBloop(!blooped, blooped ? '' : bloopNote)}
          >
            <span className="track" aria-hidden="true"><span className="knob" /></span>
            Bloop
          </button>
          <span className="hint" id={hintId}>
            {blooped
              ? 'Marked for today. Tap again to take it back.'
              : 'Slipped today? Tap to mark it.'}{' '}
            Counted on its own, never in the score.
          </span>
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
        <p className="gold">{plural(score.beyondRounds, 'round')} beyond the minimum</p>
      )}
      {score.missing.length > 0 && (
        <p className="hint">Left out of the mean: {score.missing.map((k) => COMPONENT_LABELS[k]).join(', ')}</p>
      )}
    </section>
  )
}

/**
 * Two immersions, one inside the other. Sādhana immersion stands on its own —
 * japa from its rounds and the other spiritual boxes — and total immersion is
 * every box in the routine, of which sādhana is a part. The inner arc is the
 * sādhana, the outer one the whole; the inner can never run past the outer.
 */
export function Immersion({ day, config, spiritual, total }: {
  day: Day
  config: Config
  /** Minutes in every spiritual box but japa, which is counted from rounds. */
  spiritual: number
  /** Every box's minutes, japa from its rounds — see routineMinutes. */
  total: number
}) {
  const input: ImmersionInputs = {
    japaRounds: day.japaRounds,
    spiritualMinutes: spiritual,
    minutesPerRound: config.minutesPerRound,
  }
  const base = immersionBase(day, config)
  const pct = immersionPct(input, base)
  const given = sadhanaMinutes(input)
  const totalPct = base > 0 ? (total / base) * 100 : 0
  const share = sadhanaShare(given, total)
  const basis = config.immersionBasis === 'waking' ? 'the hours you were awake' : 'the whole day'
  const arc = (r: number, v: number) => {
    const circ = 2 * Math.PI * r
    return `${Math.max(1.5, (Math.min(100, v) / 100) * circ).toFixed(2)} ${circ.toFixed(2)}`
  }

  return (
    <div
      className="immersion"
      title={`Sādhana immersion is japa from its rounds and the minutes in every other spiritual box; total immersion is every box. Both are a share of ${basis}. The morning program counts towards the score instead.`}
    >
      <span className="immArc" aria-hidden="true">
        <svg viewBox="0 0 60 60">
          <circle cx="30" cy="30" r="27" className="track" />
          {totalPct > 0 && <circle cx="30" cy="30" r="27" className="fill all" strokeDasharray={arc(27, totalPct)} transform="rotate(-90 30 30)" />}
          <circle cx="30" cy="30" r="20" className="track" />
          {pct > 0 && <circle cx="30" cy="30" r="20" className="fill" strokeDasharray={arc(20, pct)} transform="rotate(-90 30 30)" />}
        </svg>
      </span>
      <div>
        <span className="lab">Sādhana immersion</span>
        <span className="v">{pct.toFixed(1)}%</span>
        <span className="hint">{hm(given)} of sādhana</span>
        <span className="tot">
          <b>{totalPct.toFixed(1)}%</b> total immersion, {hm(total)} in all
          {share != null && given > 0 ? <>; sādhana is {Math.round(share * 100)}% of it</> : null}
        </span>
        {/* Not capped: the figure is the record. Past 100% the arc stays full
            and this says why, rather than leaving a number that reads as a fault. */}
        {totalPct > 100 && (
          <span className="over">
            {config.immersionBasis === 'waking'
              ? 'More is logged than the hours between waking and bed. Check the times?'
              : 'More is logged than the day holds. Check the boxes?'}
          </span>
        )}
      </div>
    </div>
  )
}
