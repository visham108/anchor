import type { Config, Day, MorningProgram, ProgramSection } from '../lib/types'
import { hm, isTime } from '../lib/date'
import { japaRoundTarget } from '../lib/day'
import {
  PROGRAM_SECTIONS, barometerTier, programBreakdown,
  scoreSection, scoreSleep, scoreWake, type DayScore, type ScoreComponent,
} from '../lib/sadhana/scoring'
import { immersionPct, sadhanaMinutes, type ImmersionInputs } from '../lib/sadhana/immersion'

const COMPONENT_LABELS: Record<ScoreComponent, string> = {
  wake: 'Wake-up',
  sleep: 'In bed',
  hearing: 'Hearing',
  reading: 'Reading',
  seva: 'Sevā',
  japa: 'Japa',
  morningProgram: 'Morning program',
}

/** Wake, in bed, rounds and bloop: the four things no time box records. */
export function SadhanaQuick({
  day, config, onChange, spiritual, arati,
}: {
  day: Day
  config: Config
  onChange: (change: (d: Day) => Day) => void
  /** Minutes in every spiritual box but japa, which is counted from rounds. */
  spiritual: number
  /** Of those, the Ārati box, so attending maṅgala is not counted twice. */
  arati: number
}) {
  const roundTarget = japaRoundTarget(day, config)
  const rounds = day.japaRounds ?? 0
  const beyond = Math.max(0, rounds - roundTarget)
  const wakeScore = scoreWake(day.wakeAt)
  const sleepScore = scoreSleep(day.sleepAt)

  const immersionInput: ImmersionInputs = {
    japaRounds: day.japaRounds,
    spiritualMinutes: spiritual,
    aratiMinutes: arati,
    morningProgram: day.morningProgram,
    minutesPerRound: config.minutesPerRound,
  }
  const immersion = immersionPct(immersionInput)
  const given = sadhanaMinutes(immersionInput)

  return (
    <div className="strip">
      <div className="sc gl">
        <label className="lab" htmlFor="wake">Woke at</label>
        <input
          id="wake"
          type="time"
          value={day.wakeAt ?? ''}
          onChange={(e) => {
            const v = e.target.value
            onChange((d) => ({ ...d, wakeAt: isTime(v) ? v : null }))
          }}
        />
        <span className="hint">{wakeScore == null ? 'Not recorded' : `Scores ${wakeScore}`}</span>
      </div>

      <div className="sc gl">
        <label className="lab" htmlFor="sleep">In bed at</label>
        <input
          id="sleep"
          type="time"
          value={day.sleepAt ?? ''}
          onChange={(e) => {
            const v = e.target.value
            onChange((d) => ({ ...d, sleepAt: isTime(v) ? v : null }))
          }}
        />
        <span className="hint">{sleepScore == null ? 'Not recorded' : `Scores ${sleepScore}`}</span>
      </div>

      <div className="sc gl">
        <label className="lab" htmlFor="rounds">Japa rounds</label>
        <input
          id="rounds"
          type="number"
          inputMode="numeric"
          min={0}
          max={200}
          step={1}
          value={day.japaRounds == null ? '' : String(day.japaRounds)}
          onChange={(e) => {
            const raw = e.target.value
            if (raw === '') {
              onChange((d) => ({ ...d, japaRounds: null }))
              return
            }
            const n = Number(raw)
            if (!Number.isFinite(n)) return
            const r = Math.max(0, Math.min(200, Math.round(n)))
            // Rounds set the japa box's minutes too, at the configured rate.
            // Minutes can then be adjusted on their own for a slower day.
            const minutes = Math.round(r * config.minutesPerRound)
            onChange((d) => ({ ...d, japaRounds: r, log: { ...d.log, japa: minutes * 60 } }))
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
        <span className="hint">
          {day.japaRounds == null
            ? `Full marks at ${roundTarget}`
            : beyond > 0
              ? `Full marks at ${roundTarget} · ${beyond} beyond`
              : `${roundTarget - rounds} to go of ${roundTarget}`}
        </span>
      </div>

      <div
        className="sc gl"
        title="Japa from its rounds, every spiritual box — hearing, reading, śloka, sevā, ārati and kīrtana — and the morning program, as a share of the day."
      >
        <span className="lab">Immersion</span>
        <span className="v">{immersion.toFixed(1)}<small style={{ fontSize: '.5em', color: 'var(--mute)' }}>%</small></span>
        <span className="hint">{hm(given)} given to sādhana</span>
      </div>
    </div>
  )
}

/** The four morning-program sections, each a toggle that can carry a time. */
export function MorningProgramCard({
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

  function setSection(key: keyof MorningProgram, value: ProgramSection) {
    onChange({ ...program, [key]: value })
  }

  return (
    <div className="sc gl" style={{ padding: 'clamp(16px, 2vw, 22px)' }}>
      <div className="scoreTop">
        <span className="lab">Morning program</span>
        <b className="den">{got}<span> / 100</span></b>
      </div>
      <div className="mp">
        {PROGRAM_SECTIONS.map((spec) => {
          const value = program[spec.key]
          const on = Boolean(value)
          const at = typeof value === 'string' ? value : ''
          return (
            <div key={spec.key} className={on ? 'mpPair on' : 'mpPair'}>
              <button
                type="button"
                className="mpRow"
                aria-pressed={on}
                onClick={() => setSection(spec.key, on ? false : true)}
              >
                <span>{spec.label}</span>
                <span className="pts">{scoreSection(value, spec)} / {spec.max}</span>
              </button>
              {on && (
                <input
                  type="time"
                  aria-label={`${spec.label} arrival time`}
                  value={at}
                  onChange={(e) => setSection(spec.key, isTime(e.target.value) ? e.target.value : true)}
                />
              )}
            </div>
          )
        })}
      </div>
      <span className="hint">Attended scores in full. Add an arrival time to score the tier.</span>

      <div className="bloop" style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        <button
          type="button"
          className="ghost"
          aria-pressed={blooped}
          onClick={() => onBloop(!blooped, blooped ? '' : bloopNote)}
        >
          {blooped ? 'Blooped' : 'Mark a bloop'}
        </button>
        <span className="note">Counted on its own. Never in the score.</span>
      </div>
      {blooped && (
        <label className="hint" style={{ display: 'grid', gap: 4 }}>
          A note, if it helps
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

/** Today's sādhana score, with every component visible rather than hidden. */
export function ScoreCard({ score }: { score: DayScore }) {
  const tier = barometerTier(score.overall)
  const rows = (Object.keys(COMPONENT_LABELS) as ScoreComponent[]).map((k) => ({
    key: k,
    label: COMPONENT_LABELS[k],
    value: score.components[k],
  }))

  return (
    <div className="sc gl score" style={{ padding: 'clamp(16px, 2vw, 22px)' }}>
      <span className="lab">Sādhana score</span>
      <div className="scoreTop">
        <span className="n">{score.overall == null ? '—' : score.overall.toFixed(1)}</span>
        <span className="t">{tier ?? 'Nothing recorded yet'}</span>
      </div>
      <div className="bars">
        {rows.map((r) => (
          <div key={r.key} className={r.value == null ? 'r absent' : 'r'}>
            <span>{r.label}</span>
            <div className="t2">
              <i style={{ width: `${r.value ?? 0}%`, background: r.value == null ? 'var(--track)' : undefined }} />
            </div>
            <b>{r.value == null ? '—' : r.value}</b>
          </div>
        ))}
      </div>
      {score.beyondRounds > 0 && (
        <span className="over">{score.beyondRounds} rounds beyond the minimum</span>
      )}
      {score.missing.length > 0 && (
        <span className="hint">
          {score.missing.length === 1 ? 'Left out of the mean: ' : 'Left out of the mean: '}
          {score.missing.map((k) => COMPONENT_LABELS[k]).join(', ')}
        </span>
      )}
    </div>
  )
}
