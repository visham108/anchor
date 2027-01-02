import { useMemo, useState } from 'react'
import { DataTable, Figure, SplitBar, TimeLine } from '../../components/charts'
import { Donut, Tiles } from '../../components/figures'
import { Seg } from '../../components/ui'
import { formatDay, hm } from '../../lib/date'
import { CATEGORIES, type Activity, type CategoryKey } from '../../lib/types'
import { nightLength } from '../../lib/insights/sadhana'
import { dayRows, habits, recordRows, settledRows, typicalDay, windowBefore, type DayRow } from '../../lib/insights/routine'
import { bucketize, bucketLabel, bucketName, defaultGrain, GRAINS, mean, type Grain } from '../../lib/insights/trend'
import { rangeDays, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { BoxBar, HabitsFigure, NothingYet, pc, signed, THE_REST } from './parts'
import { shares } from '../../lib/percent'
import { plural } from '../../lib/plural'

const ORDER: CategoryKey[] = ['s', 'm', 'f', 'b', 'p']
const REST: CategoryKey[] = ['m', 'f', 'b', 'p']
const SADHANA = 'Sādhana'

/**
 * The whole day, kept to what matters: how it is split between sādhana and the
 * rest, where the 24 hours go, how the two sides move over time, what each
 * side is made of, and which routine habits have gone quiet. How each box
 * stands against its minimum is Catch up's. The sādhana's own detail lives in the Sādhana lens.
 */
export function DayLens({ range }: { range: Range }) {
  const { activities, config, dayFor, days: stored, today } = useStore()

  const dates = useMemo(() => rangeDays(range), [range])
  const rows = useMemo(() => dayRows(activities, dayFor, config, dates, today), [activities, dayFor, config, dates, today])
  const before = useMemo(
    () => (range.preset === 'all' ? [] : dayRows(activities, dayFor, config, windowBefore(dates, today), today)),
    [activities, dayFor, config, dates, today, range.preset],
  )

  const typical = useMemo(() => typicalDay(rows), [rows])
  const record = useMemo(() => recordRows(activities, stored, dayFor, config, today), [activities, stored, dayFor, config, today])
  const kept = useMemo(() => habits(activities, rows, today, record), [activities, rows, today, record])

  const [grainChoice, setGrain] = useState<Grain | null>(null)
  const grain = grainChoice ?? defaultGrain(dates.length)

  // One rule for every average here, and it is Home's: each past day in range
  // counts, and a day not filled in counts as nothing given.
  const past = rows.filter((r) => !r.isToday)
  const settled = past.length
  const settledRecorded = settledRows(rows)
  const tracked = settledRecorded.length
  const aDay = (rs: DayRow[], pick: (r: DayRow) => number) => mean(rs.map(pick)) ?? 0
  const used = activities.filter((a) => past.some((r) => (r.byBox[a.id] ?? 0) > 0))
  const perBox = new Map(used.map((a) => [a.id, aDay(past, (r) => r.byBox[a.id] ?? 0)]))
  const boxesOf = (k: CategoryKey) => used.filter((a) => a.category === k).reduce((s, a) => s + (perBox.get(a.id) ?? 0), 0)
  // The two sides split the time given exactly, with time done in parallel
  // counted once; the boxes and categories each keep all of theirs.
  const given = aDay(past, (r) => r.minutes)
  const sDay = aDay(past, (r) => r.spiritual)
  const restDay = given - sDay
  const sShare = given ? (sDay / given) * 100 : null
  const catDay = (k: CategoryKey) => (k === 's' ? sDay : boxesOf(k))
  const restBoxes = REST.reduce((s, k) => s + boxesOf(k), 0)
  const twice = sDay + restBoxes - given
  const parallel = twice >= 0.5
  const catShares = parallel ? ORDER.map((k) => Math.round((catDay(k) / given) * 100)) : shares(ORDER.map(catDay), 0)
  // The first day on record with anything outside sādhana: its line over time begins there.
  const restSince = record.find((r) => r.rest > 0)?.date ?? null

  const axis = (k: string) => bucketLabel(k, grain)
  const tip = (k: string) => bucketName(k, grain)
  const grainWord = GRAINS.find((g) => g.value === grain)?.label.toLowerCase() ?? 'daily'

  const sides = bucketize(rows, grain).map(({ key, rows: rs }) => {
    // A period with nothing filled in is a gap; in any other, an empty day counts as zero.
    const all = rs.filter((r) => !r.isToday)
    const kept = all.some((r) => r.tracked)
    const spiritual = kept ? aDay(all, (r) => r.spiritual) : null
    const rest = kept && restSince && all[all.length - 1]!.date >= restSince ? aDay(all, (r) => r.rest) : null
    return { key, spiritual, rest, share: spiritual != null && rest != null && spiritual + rest > 0 ? (spiritual / (spiritual + rest)) * 100 : null }
  })

  if (tracked === 0) {
    return (
      <NothingYet label={range.label} todayOnly={rows.some((r) => r.isToday && r.tracked)} />
    )
  }

  const compared = before.some((r) => r.tracked)
  const sChange = compared ? sDay - aDay(before, (r) => r.spiritual) : null
  const restBefore = aDay(before, (r) => r.rest)
  const rChange = compared ? restDay - restBefore : null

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

  /* ── the 24 hours: the night from bed to waking, then the two sides, then what no box holds.
        Sleep by day is not recorded, so it falls in the last ── */
  const nights = past.map((r) => nightLength(r.bedBefore, r.wake)).filter((m): m is number => m != null)
  const asleep = mean(nights)
  const open = asleep == null ? null : Math.max(0, 1440 - asleep - given)

  return (
    <>
      <Figure
        wide
        title={given ? `${pc(sShare)} of the time given went to sādhana: ${hm(sDay)} a day, and ${hm(restDay)} to the rest` : `What ${range.label} held`}
        note={`${hm(given * settled)} given across ${tracked} of ${settled} days. Averages are over every past day, one not filled in counting as zero, as on Home and in the Sādhana view. Today is not counted.`}
        table={
          <DataTable
            columns={[{ key: 'c', label: 'Category', lead: true }, { key: 'd', label: 'A day' }, { key: 's', label: 'Share' }]}
            rows={[
              ...ORDER.map((k, i) => ({ c: CATEGORIES[k], d: hm(catDay(k)), s: given ? `${catShares[i]}%` : '—' })),
              ...(parallel ? [{ c: 'In two at once, counted once', d: `−${hm(twice)}`, s: '' }] : []),
              { c: 'Time given', d: hm(given), s: given ? '100%' : '—' },
            ]}
          />
        }
      >
        <SplitBar
          of={parallel ? given : undefined}
          format={(v) => `${hm(v)} a day`}
          parts={ORDER.map((k) => ({ key: k, name: CATEGORIES[k], value: catDay(k), colour: `var(--${k})` }))}
        />
        {parallel && <p className="cap">{hm(twice)} a day was done in two boxes at once: each category keeps it, and the time given counts it once.</p>}
        <Tiles
          items={[
            { key: 'sad', value: hm(sDay), label: `${SADHANA} a day`, note: sChange == null ? undefined : `${signed(sChange)} on the ${settled} days before`, lit: true },
            { key: 'rest', value: hm(restDay), label: `${THE_REST} a day`, note: rChange == null ? undefined : restBefore === 0 && restDay > 0 ? 'begun in this period' : `${signed(rChange)} on the ${settled} days before` },
            { key: 'typ', value: typical ? hm(typical.median) : '—', label: 'A typical day filled in', note: typical && typical.days > 3 ? `half fall between ${hm(typical.low)} and ${hm(typical.high)}` : 'all boxes, the middle day' },
            { key: 'rec', value: `${tracked} of ${settled}`, label: 'Days filled in', note: typical?.fullest ? `the fullest ${formatDay(typical.fullest.date, { weekday: 'short', year: undefined })}, ${hm(typical.fullest.minutes)}` : undefined },
          ]}
        />
      </Figure>

      {asleep != null && open != null && (
        <Figure
          wide
          title={`Of the 24 hours, ${hm(asleep)} of night sleep, ${hm(sDay)} in sādhana, ${hm(restDay)} in the rest`}
          note={`Night sleep is the average night, bedtime to the next waking, over the ${plural(nights.length, 'night')} that hold both; Home shows the middle night, which a few short or long ones do not move. A night under 2 hours or over 14 is taken for a slip in the entry and left out. Sleep by day is not recorded, so a nap falls in what no box holds, with meals, travel and the rest.`}
          table={
            <DataTable
              columns={[{ key: 'k', label: 'Part of the day', lead: true }, { key: 'v', label: 'A day' }, { key: 's', label: 'Share' }]}
              rows={[['Night sleep', asleep], [SADHANA, sDay], [THE_REST, restDay], ['Not in any box, naps included', open]].map(([k, v], i, all) => ({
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
              centre={<><b>{hm(given)}</b><span>in the boxes</span></>}
              slices={[
                { key: 'sleep', name: 'Night sleep', value: asleep, colour: 'var(--ink)' },
                { key: 's', name: SADHANA, value: sDay, colour: 'var(--s)' },
                { key: 'rest', name: THE_REST, value: restDay, colour: 'var(--imm-rest)' },
                { key: 'open', name: 'Not in any box', value: open, colour: 'var(--track)', hollow: true },
              ]}
            />
            <Tiles
              items={[
                { key: 'awake', value: hm(1440 - asleep), label: 'From waking to bed' },
                { key: 'boxed', value: pc((given / Math.max(1, 1440 - asleep)) * 100), label: 'Of that, in a box', lit: true },
                { key: 'sad', value: pc((sDay / Math.max(1, 1440 - asleep)) * 100), label: 'Of that, in sādhana' },
                { key: 'open', value: hm(open), label: 'Not in any box', note: 'naps included' },
              ]}
            />
          </div>
        </Figure>
      )}

      <div className="insBar wide">
        <h2>Over time</h2>
        <Seg label="Draw the charts by" value={grain} options={GRAINS} onChange={setGrain} />
      </div>

      <Figure
        wide
        title={grain === 'day' ? 'Sādhana and the rest, day by day' : `Sādhana and the rest, ${grainWord}`}
        note={`Minutes on each side${grain === 'day' ? '' : ', a day on average, one not filled in counting as zero'}. ${restSince && restSince > dates[0]! ? `The rest begins on ${formatDay(restSince, { year: undefined })}, the first day anything outside sādhana was recorded.` : ''}`}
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
            { id: 'rest', name: THE_REST, colour: 'var(--imm-rest)', points: sides.map((x) => ({ x: x.key, y: x.rest })) },
          ]}
        />
      </Figure>

      <Figure
        wide
        title={sidesTitle(sLead, rLead, perBox)}
        note={`Every box in use, a day on average over the whole range, on one scale across both sides. The share is the box’s part of its side.${parallel ? ' Time done in two boxes at once is kept by both here, so the two sides add up to more than the time given.' : ''}`}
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
            <h4><span>{SADHANA}</span><b>{hm(boxesOf('s'))}</b><small>a day</small></h4>
            {sBoxes.length ? (
              <div className="byBox">
                {sBoxes.map((a) => <BoxBar key={a.id} a={a} v={perBox.get(a.id) ?? 0} top={top} share={sIn.get(a.id) ?? 0} />)}
              </div>
            ) : <p className="cap">No spiritual box was used in {range.label}.</p>}
          </div>
          <div className="side">
            <h4><span>{THE_REST}</span><b>{hm(restBoxes)}</b><small>a day{parallel ? `, ${hm(twice)} of it shared` : ''}</small></h4>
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

      <HabitsFigure habits={kept.filter((h) => h.activity.category !== 's')} from={range.from} rangeLabel={range.label} what="box in the rest" />
    </>
  )
}

function sidesTitle(s: Activity | null, r: Activity | null, perBox: Map<string, number>): string {
  if (s && r) return `${s.name} leads the sādhana at ${hm(perBox.get(s.id) ?? 0)} a day; ${r.name} leads the rest at ${hm(perBox.get(r.id) ?? 0)}`
  if (s) return `${s.name} leads the sādhana, at ${hm(perBox.get(s.id) ?? 0)} a day`
  if (r) return `${r.name} leads the day, at ${hm(perBox.get(r.id) ?? 0)}`
  return 'What each side is made of'
}
