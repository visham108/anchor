import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Pin, PinOff, Search, Trash2, X } from 'lucide-react'
import { addDays, formatDay, formatDayLong, todayKey, weekStart, WEEKDAY_NAMES } from '../lib/date'
import {
  extractTags, groupByDay, highlight, longestWritingRun, newEntry, searchEntries,
  tagCounts, wordCount, writingHeat, writingStreak,
} from '../lib/journal'
import { useStore } from '../state/store'
import { useToast } from '../state/toasts'
import type { JournalEntry } from '../lib/types'

const HEAT_WEEKS = 26
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Marks the matched words without ever building HTML from user text. */
function Marked({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>
  return (
    <>
      {highlight(text, query).map((seg, i) =>
        seg.hit ? <mark key={i}>{seg.text}</mark> : <span key={i}>{seg.text}</span>,
      )}
    </>
  )
}

export function Journal() {
  const { id: wanted } = useParams()
  const navigate = useNavigate()
  const { journal, today, addEntry, updateEntry, removeEntry } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  // A link to one entry opens it, once.
  useEffect(() => {
    if (!wanted) return
    setEditing(null)
    const el = document.getElementById(`entry-${wanted}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [wanted])

  const found = useMemo(
    () => searchEntries(journal, { text: query, tags, from: from || undefined, to: to || undefined }),
    [journal, query, tags, from, to],
  )
  const days = useMemo(() => groupByDay(found), [found])
  const allTags = useMemo(() => tagCounts(journal), [journal])
  const streak = useMemo(() => writingStreak(journal, today), [journal, today])
  const words = useMemo(() => journal.reduce((s, e) => s + wordCount(e.body), 0), [journal])

  const heatFrom = weekStart(addDays(today, -7 * (HEAT_WEEKS - 1)))
  const heat = useMemo(() => writingHeat(journal, heatFrom, today), [journal, heatFrom, today])
  const weeks = useMemo(() => {
    const out: Array<Array<{ date: string; count: number }>> = []
    for (let i = 0; i < heat.length; i += 7) out.push(heat.slice(i, i + 7))
    return out
  }, [heat])
  const longest = useMemo(() => longestWritingRun(journal), [journal])
  const written = heat.filter((d) => d.count > 0).length

  const narrowed = Boolean(query || tags.length || from || to)

  function startEdit(e: JournalEntry) {
    setEditing(e.id)
    setDraft(e.body)
  }

  function commitEdit(e: JournalEntry) {
    const body = draft.trim()
    setEditing(null)
    if (!body || body === e.body) return
    updateEntry(e.id, (old) => ({
      ...old,
      body,
      tags: extractTags(body),
      updatedAt: new Date().toISOString(),
    }))
  }

  return (
    <>
      <header className="band sky">
        <div className="wrap">
          <div className="head">
            <div>
              <h1>Journal</h1>
              <p>
                {journal.length === 0
                  ? 'Nothing written yet.'
                  : `${journal.length} ${journal.length === 1 ? 'entry' : 'entries'} · ${words.toLocaleString('en-IN')} words`}
                {streak > 0 && ` · writing ${streak} ${streak === 1 ? 'day' : 'days'} running`}
              </p>
            </div>
          </div>

          <div className="card gl jhead">
            <Composer onSaved={(e) => toast.show('Note saved', () => removeEntry(e.id))} />
          </div>
        </div>
      </header>

      <section className="band">
        <div className="wrap">
          <div className="jhead" style={{ marginBottom: 20 }}>
            <div className="search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search the journal"
                placeholder="Search everything you have written"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {narrowed && (
                <button
                  type="button"
                  className="ghost"
                  style={{ minHeight: 36, padding: '0 12px' }}
                  onClick={() => {
                    setQuery('')
                    setTags([])
                    setFrom('')
                    setTo('')
                  }}
                >
                  <X size={15} aria-hidden="true" /> Clear
                </button>
              )}
            </div>

            {allTags.length > 0 && (
              <div className="tagbar">
                {allTags.slice(0, 24).map(({ tag, count }) => (
                  <button
                    key={tag}
                    type="button"
                    className="tag"
                    aria-pressed={tags.includes(tag)}
                    onClick={() =>
                      setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
                    }
                  >
                    #{tag}
                    <span className="n">{count}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="dates">
              <label>
                From{' '}
                <input type="date" aria-label="From date" max={to || today} value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                to{' '}
                <input type="date" aria-label="To date" min={from || undefined} max={today} value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
              {narrowed && (
                <span>
                  {found.length} of {journal.length} shown
                </span>
              )}
            </div>
          </div>

          {journal.length > 0 && (
            <div className="card2 sheet heatCard" style={{ marginBottom: 20 }}>
              <div>
                <h3>Half a year of writing</h3>
                <p className="cap">{written} of {heat.length} days have something on them.</p>
                <div className="heatWrap">
                  <div className="heatDays" aria-hidden="true">
                    <span />
                    {WEEKDAY_NAMES.map((n, i) => (
                      <span key={n}>{i % 2 === 1 ? n : ''}</span>
                    ))}
                  </div>
                  <div className="heatCols">
                    <div className="heatMonths" aria-hidden="true">
                      {weeks.map((w, i) => {
                        const month = w[0].date.slice(5, 7)
                        const previous = i > 0 ? weeks[i - 1][0].date.slice(5, 7) : null
                        return <span key={w[0].date}>{month === previous ? '' : MONTH_SHORT[Number(month) - 1]}</span>
                      })}
                    </div>
                    <div className="heat" role="img" aria-label={`Entries a day since ${formatDay(heatFrom)}.`}>
                      {heat.map((d) => (
                        <i
                          key={d.date}
                          data-n={d.count === 0 ? undefined : Math.min(3, d.count)}
                          title={`${formatDay(d.date)} — ${d.count === 0 ? 'nothing written' : `${d.count} ${d.count === 1 ? 'entry' : 'entries'}`}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <dl className="heatFacts">
                <div>
                  <dt>Writing now</dt>
                  <dd>{streak} {streak === 1 ? 'day' : 'days'} running</dd>
                </div>
                <div>
                  <dt>Longest run</dt>
                  <dd>
                    {longest ? `${longest.days} ${longest.days === 1 ? 'day' : 'days'}` : '—'}
                    {longest && longest.days > 1 && (
                      <small>{formatDay(longest.from, { year: undefined })} – {formatDay(longest.to, { year: undefined })}</small>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Words a note</dt>
                  <dd>{journal.length ? Math.round(words / journal.length) : 0}</dd>
                </div>
                <div>
                  <dt>Most used tag</dt>
                  <dd>{allTags[0] ? `#${allTags[0].tag}` : '—'}{allTags[0] && <small>{allTags[0].count} notes</small>}</dd>
                </div>
              </dl>
            </div>
          )}

          {days.length === 0 ? (
            <p className="empty">
              {journal.length === 0
                ? 'The journal is empty. Write the first line above.'
                : 'Nothing matches that. Try fewer words, or clear the filters.'}
            </p>
          ) : (
            <div className="timeline">
              {days.map(({ date, entries }) => (
                <div className="jday" key={date}>
                  <h2 className="when">
                    {formatDay(date, { year: undefined })}
                    <span>
                      {formatDayLong(date).split(',')[0]} · {entries.length} {entries.length === 1 ? 'note' : 'notes'}
                    </span>
                  </h2>
                  <div className="jentries">
                    {entries.map((e) => (
                      <article
                        key={e.id}
                        id={`entry-${e.id}`}
                        className={e.pinned ? 'jcard pin' : 'jcard'}
                      >
                        <div className="meta">
                          <time dateTime={e.at}>
                            {new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </time>
                          <span>{wordCount(e.body)} words</span>
                          {e.updatedAt !== e.createdAt && <span>edited</span>}
                          <div className="jacts">
                            <button
                              type="button"
                              className="icon"
                              aria-label={e.pinned ? `Unpin the note from ${formatDay(date)}` : `Pin the note from ${formatDay(date)}`}
                              aria-pressed={e.pinned}
                              onClick={() => updateEntry(e.id, (o) => ({ ...o, pinned: !o.pinned }))}
                            >
                              {e.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                            </button>
                            <button
                              type="button"
                              className="icon"
                              aria-label={`Delete the note from ${formatDay(date)}`}
                              onClick={() => {
                                removeEntry(e.id)
                                toast.show('Note deleted', () => addEntry(e))
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>

                        {editing === e.id ? (
                          <div className="compose">
                            <textarea
                              autoFocus
                              aria-label="Edit this note"
                              value={draft}
                              onChange={(ev) => setDraft(ev.target.value)}
                              onKeyDown={(ev) => {
                                if (ev.key === 'Escape') setEditing(null)
                                if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) commitEdit(e)
                              }}
                            />
                            <div className="foot">
                              <span className="hint">Esc discards · ⌘⏎ saves</span>
                              <div className="row">
                                <button type="button" className="ghost" onClick={() => setEditing(null)}>Cancel</button>
                                <button type="button" className="go" onClick={() => commitEdit(e)}>Save</button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="jbody asText"
                            onClick={() => startEdit(e)}
                            aria-label={`Edit the note written at ${new Date(e.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}
                          >
                            <Marked text={e.body} query={query} />
                          </button>
                        )}

                        {e.tags.length > 0 && (
                          <div className="jtags">
                            {e.tags.map((t) => (
                              <button
                                key={t}
                                type="button"
                                className="tg"
                                onClick={() => setTags((prev) => (prev.includes(t) ? prev : [...prev, t]))}
                              >
                                #{t}
                              </button>
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {wanted && (
            <p className="empty">
              <button type="button" className="ghost" onClick={() => navigate('/journal')}>
                Show the whole journal
              </button>
            </p>
          )}
        </div>
      </section>
    </>
  )
}

function Composer({ onSaved }: { onSaved: (e: JournalEntry) => void }) {
  const { addEntry } = useStore()
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const tags = extractTags(text)

  function save() {
    const body = text.trim()
    if (!body) return
    const entry = newEntry(new Date(), body, { date: todayKey() })
    addEntry(entry)
    setText('')
    onSaved(entry)
    box.current?.focus()
  }

  return (
    <div className="compose">
      <textarea
        ref={box}
        id="journal-new"
        aria-label="Write a new note"
        placeholder="Write. #tags file it; the search finds the rest."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            save()
          }
        }}
      />
      <div className="foot">
        <span className="hint">
          {tags.length > 0 ? `Filing under ${tags.map((t) => `#${t}`).join(', ')}` : '⌘⏎ saves · #tag to file it'}
        </span>
        <button type="button" className="go" disabled={!text.trim()} onClick={save}>
          Save note
        </button>
      </div>
    </div>
  )
}
