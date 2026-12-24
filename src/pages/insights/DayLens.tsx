import { useMemo, useState } from 'react'
import { BarRows, DataTable, Figure, SplitBar, TimeLine } from '../../components/charts'
import { Donut, Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm } from '../../lib/date'
import { CATEGORIES, type Activity, type CategoryKey } from '../../lib/types'
import { boxLedgers } from '../../lib/insights/catchup'
import { boxStats, engagedPerDay, trackedCount } from '../../lib/insights/boxes'
import { dayRows, habits, settledRows, typicalDay, whatChanged, windowBefore } from '../../lib/insights/routine'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, type Grain } from '../../lib/insights/trend'
import { rangeDays, settledDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { BoxBar, daysWord, HabitsFigure, pc, signed } from './parts'
import { shares } from '../../lib/percent'

const ORDER: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']
const REST: CategoryKey[] = ['m', 'f', 'b', 'p']
/** The two sides of a day, as this lens names them. */
const SADHANA = 'Sādhana'
const THE_REST = 'The rest'

/**
 * The whole day, kept to what matters: how it is split between sādhana and the
 * routine, where the 24 hours go, how the two sides move over time, what each
 * side is made of, each box against its minimum, and which routine habits
 * have gone quiet. The sādhana's own detail lives in the Sādhana lens.
 */
export function DayLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()
  const live = useMemo(() => activities.filter((a) => a.enabled), [activities])

  const dates = useMemo(() => rangeDays(range), [range])
  const rows = useMemo(() => dayRows(activities, dayFor, config, dates, today), [activities, dayFor, config, dates, today])
  const before = useMemo(
    () => (range.preset === 'all' ? [] : dayRows(activities, dayFor, config, windowBefore(dates), today)),
    [activities, dayFor, config, dates, today, range.preset],
  )
  const stats = useMemo(() => boxStats(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])
  const totals = useMemo(() => engagedPerDay(activities, dayFor, config, range, today), [activities, dayFor, config, range, today])

  const ledger = useMemo(
    () => new Map(boxLedgers(activities, stored, dayFor, config, range, today).map((l) => [l.activity.id, l])),
    [activities, stored, dayFor, config, range, today],
  )

  const typical = useMemo(() => typicalDay(rows), [rows])
  const change = useMemo(() => whatChanged(activities, rows, before), [activities, rows, before])
  const kept = useMemo(() => habits(activities, rows, today), [activities, rows, today])

  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(dates.length)

  const settledRecorded = settledRows(rows)
  const tracked = trackedCount(totals)
  const settled = settledDays(range, today).length
  const allMinutes = stats.reduce((s, b) => s + b.totalMinutes, 0)

  // A box's day is averaged from the day it began, so a box started last week
  // is not diluted by the months before it existed. The sides and the
  // categories are those averages added up, for the same reason.
  const sinceOf = new Map(kept.map((h) => [h.activity.id, h.since]))
  const aDay = (id: string) => {
    const since = sinceOf.get(id)
    if (!since) return 0
    const days = settledRecorded.filter((r) => r.date >= since)
    return days.length ? days.reduce((s, r) => s + (r.byBox[id] ?? 0), 0) / days.length : 0
  }
  const used = live.filter((a) => sinceOf.get(a.id))
  const perBox = new Map(used.map((a) => [a.id, aDay(a.id)]))
  const catDay = (k: CategoryKey) => used.filter((a) => a.category === k).reduce((s, a) => s + (perBox.get(a.id) ?? 0), 0)
  const sDay = catDay('s')
  const restDay = REST.reduce((s, k) => s + catDay(k), 0)
  const dayTotal = sDay + restDay
  const sShare = dayTotal ? (sDay / dayTotal) * 100 : null
  // The first day anything outside sādhana was recorded: before it, the rest
  // was not being kept, so it is left out rather than read as none.
  const restSince = used.filter((a) => a.category !== 's').map((a) => sinceOf.get(a.id)!).sort()[0] ?? null
  // Time done in parallel (hearing during the gym) sits in two boxes. Each box
  // keeps it in full above; the hours of the day count it once, out of the rest.
  const sharedRows = settledRecorded.filter((r) => !restSince || r.date >= restSince)
  const sharedDay = sharedRows.length ? sharedRows.reduce((s, r) => s + r.shared, 0) / sharedRows.length : 0
  const restTime = Math.max(0, restDay - sharedDay)

  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'

  const sides = bucketize(rows, grain).map(({ key, rows: rs }) => {
    const rec = rs.filter((r) => r.tracked && !r.isToday)
    const kept = restSince ? rec.filter((r) => r.date >= restSince) : []
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
    const sp = avg(rec.map((r) => r.spiritual))
    const rest = avg(kept.map((r) => r.rest))
    const spKept = avg(kept.map((r) => r.spiritual))
    return {
      key,
      spiritual: sp,
      rest,
      share: rest != null && spKept != null && spKept + rest > 0 ? (spKept / (spKept + rest)) * 100 : null,
    }
  })

  if (tracked === 0) {
    return (
      <p className="empty wide">
        Nothing was recorded in {range.label}. Try a wider range.
      </p>
    )
  }

  const n = dates.length
  const sideChange = (spiritual: boolean) =>
    change ? change.boxes.filter((b) => (b.activity.category === 's') === spiritual).reduce((s, b) => s + b.delta, 0) : null
  const sChange = sideChange(true)
  const rChange = sideChange(false)

  /* ── what each side is made of ── */
  const sBoxes = used.filter((a) => a.category === 's').sort((a, b) => (perBox.get(b.id) ?? 0) - (perBox.get(a.id) ?? 0))
  const rBoxes = used.filter((a) => a.category !== 's').sort((a, b) => REST.indexOf(a.category) - REST.indexOf(b.category) || (perBox.get(b.id) ?? 0) - (perBox.get(a.id) ?? 0))
  const top = Math.max(1, ...used.map((a) => perBox.get(a.id) ?? 0))
  const shareIn = (list: Activity[]) => new Map(list.map((a, i) => [a.id, shares(list.map((x) => perBox.get(x.id) ?? 0))[i] ?? 0]))
  const sIn = shareIn(sBoxes)
  const rIn = shareIn(rBoxes)
  const lead = (list: Activity[]) => list.reduce<Activity | null>((a, b) => (!a || (perBox.get(b.id) ?? 0) > (perBox.get(a.id) ?? 0) ? b : a), null)
  const sLead = lead(sBoxes)
  const rLead = lead(rBoxes)

  /* ── the 24 hours: asleep from bed to waking, then the two sides, then the rest awake ── */
  const nights = settledRecorded.filter((r) => r.wake != null && r.bedBefore != null).map((r) => r.wake! + 1440 - r.bedBefore!).filter((m) => m > 0 && m < 1440)
  const asleep = nights.length ? nights.reduce((a, b) => a + b, 0) / nights.length : null
  const open = asleep == null ? null : Math.max(0, 1440 - asleep - sDay - restTime)

  return (
    <>
      <Figure
        wide
        title={dayTotal ? `${pc(sShare)} of the time given went to sādhana: ${hm(sDay)} a day, and ${hm(restDay)} to everything else` : `What ${range.label} held`}
        note={`${hm(allMinutes)} given across ${tracked} of ${settled} days. Each box is averaged over the recorded days from the first day it held time, so a box begun later does not thin the day out; the two sides are those averages added up.${sharedDay >= 1 ? ` Of it, ${hm(sharedDay)} a day was done in parallel with another box: each box keeps it here, and the hours below count it once.` : ''} Today is shown and not counted.`}
        table={
          <DataTable
            columns={[{ key: 'c', label: 'Category', lead: true }, { key: 'd', label: 'A day' }, { key: 's', label: 'Share' }]}
            rows={ORDER.map((k, i) => ({ c: CATEGORIES[k], d: hm(catDay(k)), s: dayTotal ? `${shares(ORDER.map(catDay))[i]}%` : '—' }))}
          />
        }
      >
        <SplitBar
          format={(v) => `${hm(v)} a day`}
          parts={ORDER.map((k) => ({ key: k, name: k === 's' ? `${CATEGORIES.s}, the sādhana` : CATEGORIES[k], value: catDay(k), colour: `var(--${k})` }))}
        />
        <Tiles
          items={[
            { key: 'sad', value: hm(sDay), label: `${SADHANA} a day`, note: sChange == null ? undefined : `${signed(sChange)} on the ${n} days before`, lit: true },
            { key: 'rest', value: hm(restDay), label: `${THE_REST} a day`, note: rChange == null ? undefined : change!.boxes.filter((b) => b.activity.category !== 's').every((b) => b.before === 0) ? 'begun in this period' : `${signed(rChange)} on the ${n} days before` },
            { key: 'typ', value: typical ? hm(typical.median) : '—', label: 'A typical day', note: typical && typical.days > 3 ? `half fall between ${hm(typical.low)} and ${hm(typical.high)}` : 'all boxes, the middle day' },
            { key: 'rec', value: `${tracked} of ${settled}`, label: 'Days recorded', note: typical?.fullest ? `the fullest ${formatDay(typical.fullest.date, { weekday: 'short', year: undefined })}, ${hm(typical.fullest.minutes)}` : undefined },
          ]}
        />
      </Figure>

      {asleep != null && open != null && (
        <Figure
          wide
          title={`Of the 24 hours, ${hm(asleep)} asleep, ${hm(sDay)} in sādhana, ${hm(restTime)} in the routine`}
          note={`Asleep is bedtime to the next waking, averaged over the ${daysWord(nights.length)} that hold both. The sādhana and the routine are a recorded day, as above${sharedDay >= 1 ? `, with the ${hm(sharedDay)} done in parallel counted once, out of the routine` : ''}. What is left is time awake that no box holds: meals, travel, rest, the unrecorded.`}
          table={
            <DataTable
              columns={[{ key: 'k', label: 'Part of the day', lead: true }, { key: 'v', label: 'A day' }, { key: 's', label: 'Share' }]}
              rows={[['Asleep', asleep], [SADHANA, sDay], ['The routine', restTime], ['Awake, in no box', open]].map(([k, v], i, all) => ({
                k: k as string,
                v: hm(v as number),
                s: `${shares(all.map((x) => x[1] as number))[i]}%`,
              }))}
            />
          }
        >
          <div className="immer">
            <Donut
              label="The 24 hours"
              format={hm}
              centre={<><b>{hm(sDay + restTime)}</b><span>in the boxes</span></>}
              slices={[
                { key: 'sleep', name: 'Asleep', value: asleep, colour: 'var(--k-sleep)' },
                { key: 's', name: SADHANA, value: sDay, colour: 'var(--s)' },
                { key: 'rest', name: 'The routine', value: restTime, colour: 'var(--ink)' },
                { key: 'open', name: 'Awake, in no box', value: open, colour: 'var(--track)', hollow: true },
              ]}
            />
            <Tiles
              items={[
                { key: 'awake', value: hm(1440 - asleep), label: 'Awake a day' },
                { key: 'boxed', value: pc(((sDay + restTime) / Math.max(1, 1440 - asleep)) * 100), label: 'Of waking hours in a box', lit: true },
                { key: 'sad', value: pc((sDay / Math.max(1, 1440 - asleep)) * 100), label: 'Of waking hours in sādhana' },
                { key: 'open', value: hm(open), label: 'Awake, in no box' },
              ]}
            />
          </div>
        </Figure>
      )}

      <div className="insBar wide">
        <h2>Over time</h2>
        <Seg label="Show by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        wide
        title={grain === 'day' ? 'Sādhana and the rest, day by day' : `Sādhana and the rest, ${grainWord}`}
        note={`A recorded day’s minutes on each side${grain === 'day' ? '' : ', averaged over the recorded days'}. ${restSince && restSince > dates[0]! ? `The rest begins on ${formatDay(restSince, { year: undefined })}, the first day anything outside sādhana was recorded.` : ''}`}
        table={
          <DataTable
            columns={[{ key: 'd', label: grain === 'day' ? 'Day' : 'Period', lead: true }, { key: 's', label: SADHANA }, { key: 'r', label: THE_REST }, { key: 'p', label: 'Sādhana share' }]}
            rows={sides.map((x) => ({ d: tip(x.key), s: x.spiritual == null ? '—' : hm(x.spiritual), r: x.rest == null ? '—' : hm(x.rest), p: pc(x.share) }))}
          />
        }
      >
        <TimeLine
          format={(v) => hm(v)}
          minutes
          xLabel={axis}
          tipLabel={tip}
          series={[
            { id: 'sadhana', name: SADHANA, colour: 'var(--s)', points: sides.map((x) => ({ x: x.key, y: x.spiritual })) },
            { id: 'rest', name: THE_REST, colour: 'var(--ink)', points: sides.map((x) => ({ x: x.key, y: x.rest })) },
          ]}
        />
      </Figure>

      <Figure
        wide
        title={sidesTitle(sLead, rLead, perBox)}
        note="Every box in use, by its own recorded day, on one scale across both sides. The share is the box’s part of its side."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'side', label: 'Side' }, { key: 'c', label: 'Category' }, { key: 'd', label: 'A day' }, { key: 's', label: 'Share of its side' }]}
            rows={[...sBoxes, ...rBoxes].map((a) => ({
              b: a.name,
              side: a.category === 's' ? SADHANA : THE_REST,
              c: CATEGORIES[a.category],
              d: hm(perBox.get(a.id) ?? 0),
              s: `${(a.category === 's' ? sIn : rIn).get(a.id) ?? 0}%`,
            }))}
          />
        }
      >
        <div className="sides">
          <div className="side">
            <h4><span>{SADHANA}</span><b>{hm(sDay)}</b><small>a day</small></h4>
            {sBoxes.length ? (
              <div className="byBox">
                {sBoxes.map((a) => <BoxBar key={a.id} a={a} v={perBox.get(a.id) ?? 0} top={top} share={sIn.get(a.id) ?? 0} />)}
              </div>
            ) : <p className="cap">No spiritual box was used in {range.label}.</p>}
          </div>
          <div className="side">
            <h4><span>{THE_REST}</span><b>{hm(restDay)}</b><small>a day</small></h4>
            {rBoxes.length ? (
              <div className="byBox">
                {REST.map((k) => {
                  const group = rBoxes.filter((a) => a.category === k)
                  if (!group.length) return null
                  return (
                    <div className="grp" key={k}>
                      <span className="gh"><span className="dot" style={{ background: `var(--${k})` }} />{CATEGORIES[k]}<span className="gv">{hm(catDay(k))}</span></span>
                      {group.map((a) => <BoxBar key={a.id} a={a} v={perBox.get(a.id) ?? 0} top={top} share={rIn.get(a.id) ?? 0} />)}
                    </div>
                  )
                })}
              </div>
            ) : <p className="cap">Nothing outside sādhana was recorded in {range.label}.</p>}
          </div>
        </div>
      </Figure>

      <Figure
        wide
        title="Each box against its minimum"
        note="The bar is a recorded day's average from the day the box began; the hairline is the minimum it was asked for, averaged over the days it was asked. The numbers below add what was left wanting and what went beyond, and the Catch up lens has a plan for making it up."
        table={
          <DataTable
            columns={[{ key: 'b', label: 'Box', lead: true }, { key: 'a', label: 'A day' }, { key: 't', label: 'Minimum' }, { key: 's', label: 'Wanting in all' }, { key: 'o', label: 'Beyond in all' }]}
            rows={stats.map((b) => {
              const l = ledger.get(b.activity.id)
              return { b: b.activity.name, a: hm(aDay(b.activity.id)), t: hm(b.askedMinimum), s: l ? hm(l.short) : '—', o: l ? hm(l.over) : '—' }
            })}
          />
        }
      >
        <BarRows
          format={hm}
          rows={stats.map((b) => ({
            key: b.activity.id,
            label: b.activity.name,
            value: aDay(b.activity.id),
            target: b.askedMinimum,
            colour: `var(--${b.activity.category})`,
            note: `${hm(aDay(b.activity.id))} of ${hm(b.askedMinimum)}`,
          }))}
        />
      </Figure>

      <HabitsFigure habits={kept.filter((h) => h.activity.category !== 's')} from={range.from} rangeLabel={range.label} what="routine" />
    </>
  )
}

function sidesTitle(s: Activity | null, r: Activity | null, perBox: Map<string, number>): string {
  if (s && r) return `${s.name} leads the sādhana at ${hm(perBox.get(s.id) ?? 0)} a day; ${r.name} leads the rest at ${hm(perBox.get(r.id) ?? 0)}`
  if (s) return `${s.name} leads the sādhana, at ${hm(perBox.get(s.id) ?? 0)} a day`
  if (r) return `${r.name} leads the day, at ${hm(perBox.get(r.id) ?? 0)}`
  return 'What each side is made of'
}
