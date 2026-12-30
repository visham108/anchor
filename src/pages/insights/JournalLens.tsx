import { useMemo } from 'react'
import { BarRows, Columns, DataTable, Figure, TimeLine } from '../../components/charts'
import { formatDay } from '../../lib/date'
import { longestWritingRun, searchEntries, tagCounts, writingStreak } from '../../lib/journal'
import { byWeek, journalSummary, tagsByMonth } from '../../lib/insights/journalStats'
import { partWeek, type Range } from '../../lib/insights/range'
import { useStore } from '../../state/store'
import { oneDecimal } from './parts'
import { WritingMap } from './WritingMap'

const TAG_COLOURS = ['var(--s)', 'var(--m)', 'var(--f)', 'var(--b)', 'var(--p)']

export function JournalLens({ range }: { range: Range }) {
  const { journal, today } = useStore()

  const inRange = useMemo(
    () => searchEntries(journal, { from: range.from, to: range.to }),
    [journal, range.from, range.to],
  )
  const summary = useMemo(() => journalSummary(journal, range), [journal, range])
  const weeks = useMemo(() => byWeek(journal, range), [journal, range])
  const tags = useMemo(() => tagCounts(inRange), [inRange])
  const top = useMemo(() => tags.slice(0, 5).map((t) => t.tag), [tags])
  const months = useMemo(() => tagsByMonth(journal, range, top), [journal, range, top])
  const streak = useMemo(() => writingStreak(journal, today), [journal, today])
  const longest = useMemo(() => longestWritingRun(journal), [journal])

  if (!inRange.length) {
    return (
      <>
        <p className="empty wide">Nothing was written in {range.label}. Try a wider range.</p>
        {journal.length > 0 && <WritingMap />}
      </>
    )
  }

  // Three whole weeks make a line; fewer say more as columns.
  const parts = new Set(weeks.filter((w) => partWeek(w.key, range, today)).map((w) => w.key))
  const asLine = weeks.length - parts.size >= 3

  // The weeks and the tags stand side by side; the months, when there are enough, take a row.
  const byMonth = months.length > 2 && top.length > 0

  return (
    <>
      <Figure
        wide
        title={`${summary.entries} ${summary.entries === 1 ? 'note' : 'notes'} over ${summary.daysWritten} ${summary.daysWritten === 1 ? 'day' : 'days'}`}
        note={`${summary.words.toLocaleString('en-IN')} words in all, ${summary.medianWords} in a typical note.`}
      >
        <div className="streaks">
          <div className={streak > 0 ? 'stk lit' : 'stk'}>
            <b>{streak}</b>
            <span>Days running now</span>
          </div>
          <div className="stk">
            <b>{longest?.days ?? 0}</b>
            <span>Longest run ever</span>
          </div>
          <div className="stk">
            <b>{summary.medianWords}</b>
            <span>Words in a typical note</span>
          </div>
          <div className="stk">
            <b>{summary.longestNote}</b>
            <span>Longest note</span>
          </div>
          <div className="stk">
            <b>{tags.length}</b>
            <span>Tags in use</span>
          </div>
        </div>
      </Figure>

      <WritingMap />

      <Figure
        title="Notes written, by week"
        note={`Weeks start on Monday. An empty week counts as none.${asLine && parts.size ? ' A week cut off by the range, or not over yet, is hollow and left out of the average.' : ''}`}
        table={
          <DataTable
            columns={[{ key: 'w', label: 'Week of', lead: true }, { key: 'e', label: 'Notes' }, { key: 'd', label: 'Words' }]}
            rows={weeks.map((w) => ({ w: formatDay(w.key), e: w.entries, d: w.words }))}
          />
        }
      >
        {asLine ? (
          <TimeLine
            integer
            dots
            marks="notes"
            format={oneDecimal}
            tipLabel={(x) => `Week of ${formatDay(x, { year: undefined })}`}
            series={[{ id: 'notes', name: 'Notes', colour: 'var(--s)', partial: parts, points: weeks.map((w) => ({ x: w.key, y: w.entries })) }]}
          />
        ) : <Columns
          format={(v) => String(Math.round(v))}
          colour="var(--s)"
          integer
          bars={weeks.map((w) => ({
            key: w.key,
            label: w.label,
            value: w.entries,
            title: `Week of ${formatDay(w.key)}: ${w.entries} ${w.entries === 1 ? 'note' : 'notes'}, ${w.words} words`,
          }))}
        />}
      </Figure>

      <Figure
        title={tags[0] ? `#${tags[0].tag} is what you write about most` : 'Tags'}
        note="Every tag used in the range, commonest first."
        table={
          <DataTable
            columns={[{ key: 't', label: 'Tag', lead: true }, { key: 'n', label: 'Notes' }]}
            rows={tags.map((t) => ({ t: `#${t.tag}`, n: t.count }))}
          />
        }
      >
        <BarRows
          format={(v) => String(Math.round(v))}
          rows={tags.slice(0, 12).map((t) => ({
            key: t.tag,
            label: `#${t.tag}`,
            value: t.count,
            // One ranked series, so one colour: a hue per rank would change
            // every time the ranking does, and would mean nothing.
            colour: 'var(--s)',
          }))}
        />
      </Figure>

      {byMonth && (
        <Figure
          wide
          title="What held your attention, month by month"
          note="The five commonest tags, counted in each month of the range."
          table={
            <DataTable
              columns={[{ key: 'm', label: 'Month', lead: true }, ...top.map((t) => ({ key: t, label: `#${t}` }))]}
              rows={months.map((m) => ({
                m: m.label,
                ...Object.fromEntries(top.map((t) => [t, m.counts[t] ?? 0])),
              }))}
            />
          }
        >
          <TimeLine
            format={(v) => String(Math.round(v))}
            integer
            series={top.map((t, i) => ({
              id: t,
              name: `#${t}`,
              colour: TAG_COLOURS[i % TAG_COLOURS.length],
              points: months.map((m) => ({ x: m.month, y: m.counts[t] ?? 0 })),
            }))}
          />
        </Figure>
      )}
    </>
  )
}
