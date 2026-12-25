import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CloudSun, MapPin, Pencil, Pin, PinOff, Search, Trash2, X } from 'lucide-react'
import { NoteAttachments } from '../components/Photos'
import { AttachButton, AttachmentList, useAttachments, useDropFiles } from '../components/Attach'
import { addDays, formatDay, formatDayLong, timeOfDay, todayKey, weekStart, WEEKDAY_NAMES } from '../lib/date'
import {
  extractTags, groupByDay, highlight, longestWritingRun, monthDay, newEntry, quickRanges, readingBody,
  searchEntries, tagCounts, tagsAtoZ, tagsMatching, wordCount, writingHeat, writingStreak,
} from '../lib/journal'
import { DictateButton, DictationHint, useDictation } from '../components/Dictate'
import { useStore } from '../state/store'
import { TagPicker } from '../components/Tags'
import { useToast } from '../state/toasts'
import type { JournalEntry } from '../lib/types'
import { plural } from '../lib/plural'
import { usePageTitle } from '../lib/title'
import { DateField, Seg } from '../components/ui'
import type { NoteOrder } from '../lib/journal'
import { dropDraft, isSaveKey, saveHint, useDraft } from '../lib/drafts'

const HEAT_WEEKS = 26
/** How many tags the row under the search shows before "Show all". */
const TAGS_FOLDED = 20
const ORDER_KEY = 'anchor.journal.order'
const ORDERS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
] as const

function rememberedOrder(): NoteOrder {
  try {
    return localStorage.getItem(ORDER_KEY) === 'oldest' ? 'oldest' : 'newest'
  } catch {
    return 'newest'
  }
}

/** A map that scrolls opens on its latest weeks. */
const toEnd = (el: HTMLDivElement | null) => {
  if (el) el.scrollLeft = el.scrollWidth
}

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
  usePageTitle('Journal')
  const { id: wanted } = useParams()
  const navigate = useNavigate()
  const { journal, today, addEntry, updateEntry, removeEntry } = useStore()
  const toast = useToast()

  const [query, setQuery] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [onThisDay, setOnThisDay] = useState(false)
  const [order, setOrder] = useState<NoteOrder>(rememberedOrder)
  const [editing, setEditing] = useState<string | null>(null)

  // A link to one entry opens it, once.
  useEffect(() => {
    if (!wanted) return
    setEditing(null)
    const el = document.getElementById(`entry-${wanted}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [wanted])

  useEffect(() => {
    try {
      localStorage.setItem(ORDER_KEY, order)
    } catch {
      /* nothing to do if the browser will not keep it */
    }
  }, [order])

  const found = useMemo(
    () =>
      searchEntries(journal, {
        text: query,
        tags,
        from: from || undefined,
        to: to || undefined,
        monthDay: onThisDay ? monthDay(today) : undefined,
      }),
    [journal, query, tags, from, to, onThisDay, today],
  )
  const days = useMemo(() => groupByDay(found, order), [found, order])
  const ranges = useMemo(() => quickRanges(journal, today), [journal, today])
  // The pick that is lit follows the dates, so typing a date unlights it.
  const picked = onThisDay
    ? 'thisday'
    : ranges.find((r) => r.id !== 'thisday' && r.from === from && r.to === to)?.id ?? null
  const allTags = useMemo(() => tagCounts(journal), [journal])
  const [allShown, setAllShown] = useState(false)
  const tagRow = useMemo(() => {
    const byName = tagsAtoZ(allTags)
    // Typing narrows the row to the tags that match, all of them.
    if (query.trim()) {
      const hits = tagsMatching(byName, query)
      return [...byName.filter((t) => tags.includes(t.tag) && !hits.includes(t)), ...hits]
    }
    if (allShown || byName.length <= TAGS_FOLDED) return byName
    // Folded: the first few by name, and any picked tag further on.
    return byName.filter((t, i) => i < TAGS_FOLDED || tags.includes(t.tag))
  }, [allTags, query, tags, allShown])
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

  const narrowed = Boolean(query || tags.length || from || to || onThisDay)


  return (
    <div className="page journal">
      <header className="pageHead">
        <h1>Journal</h1>
        <p className="sub">
          {journal.length === 0
            ? 'Nothing written yet. The first line goes in the box below.'
            : `${plural(journal.length, 'note')}, ${words.toLocaleString('en-IN')} words.`}
          {streak > 0 && ` Writing ${streak} ${streak === 1 ? 'day' : 'days'} running.`}
        </p>
      </header>

      <div className="journalTop">
        <div className="paper">
          <Composer onSaved={(e) => toast.show('Note saved', () => removeEntry(e.id))} />
        </div>

        {journal.length > 0 && (
          <section className="card2 heatCard">
            <div>
              <h2 id="heat-h">Half a year of writing</h2>
              <p className="cap">{written} of {heat.length} days have something on them.</p>
              <div className="heatWrap" ref={toEnd} tabIndex={0} role="region" aria-labelledby="heat-h">
                <div className="heatDays" aria-hidden="true">
                  <span />
                  {/* The columns run Monday to Sunday; label Mon, Wed, Fri. */}
                  {[1, 2, 3, 4, 5, 6, 0].map((d, i) => (
                    <span key={d}>{i % 2 === 0 ? WEEKDAY_NAMES[d] : ''}</span>
                  ))}
                </div>
                <div className="heatCols">
                  <div className="heatMonths" aria-hidden="true">
                    {weeks.map((w, i) => {
                      const month = w[0].date.slice(0, 7)
                      const turns = i === 0 || weeks[i - 1][0].date.slice(0, 7) !== month
                      // The first month is named only if the next is not close enough to crowd it.
                      const crowded = i === 0 && weeks.slice(1, 3).some((x) => x[0].date.slice(0, 7) !== month)
                      return <span key={w[0].date}>{turns && !crowded ? formatDay(w[0].date, { day: undefined, year: undefined }) : ''}</span>
                    })}
                  </div>
                  <div className="heat" role="img" aria-label={`Notes a day since ${formatDay(heatFrom)}.`}>
                    {heat.map((d) => (
                      <i
                        key={d.date}
                        data-n={d.count === 0 ? undefined : Math.min(3, d.count)}
                        title={`${formatDay(d.date)}: ${d.count === 0 ? 'nothing written' : plural(d.count, 'note')}`}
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
                <dd>{allTags[0] ? `#${allTags[0].tag}` : '—'}{allTags[0] && <small>{plural(allTags[0].count, 'note')}</small>}</dd>
              </div>
            </dl>
          </section>
        )}
      </div>

      <div className="finder">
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
              className="quiet"
              onClick={() => {
                setQuery('')
                setTags([])
                setFrom('')
                setTo('')
                setOnThisDay(false)
              }}
            >
              <X size={15} aria-hidden="true" /> Clear
            </button>
          )}
        </div>

        {allTags.length > 0 && (
          <div className="tags">
            <p className="cap tagsHead">
              {plural(allTags.length, 'tag')}
              {query.trim() && `, ${tagsMatching(allTags, query).length} matching`}
            </p>
            <div className="tagbar" id="tagbar">
              {tagRow.map(({ tag, count }) => (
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
              {!query.trim() && allTags.length > TAGS_FOLDED && (
                <button
                  type="button"
                  className="quiet tagsMore"
                  aria-expanded={allShown}
                  aria-controls="tagbar"
                  onClick={() => setAllShown((v) => !v)}
                >
                  {allShown ? 'Show fewer' : `Show all ${allTags.length} tags`}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="when">
          <Seg label="Order of notes" value={order} options={ORDERS} onChange={setOrder} />
          <div className="picks" role="group" aria-label="Which stretch of the journal">
            {ranges.map((r) => (
              <button
                key={r.id}
                type="button"
                className="tag"
                aria-pressed={picked === r.id}
                onClick={() => {
                  setOnThisDay(r.id === 'thisday')
                  setFrom(r.from)
                  setTo(r.to)
                }}
              >
                {r.label}
                <span className="n">{r.count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="dates">
          <span className="between">
            From
            <DateField
              label="From date"
              empty="the start"
              max={to || today}
              value={from}
              onChange={(v) => {
                setOnThisDay(false)
                setFrom(v)
              }}
            />
            to
            <DateField
              label="To date"
              empty="today"
              min={from || undefined}
              max={today}
              value={to}
              onChange={(v) => {
                setOnThisDay(false)
                setTo(v)
              }}
            />
          </span>
          {narrowed && (
            <span>
              {found.length} of {journal.length} shown
            </span>
          )}
        </div>
      </div>

      {journal.length === 0 ? null : days.length === 0 ? (
        <p className="empty">Nothing matches that. Try fewer words, or clear the filters.</p>
      ) : (
        <div className="timeline">
          {days.map(({ date, entries }) => (
            <div className="jday" key={date}>
              <h2 className="when">
                {/* The year shows once a note is from another year than this one. */}
                {formatDay(date, date.slice(0, 4) === today.slice(0, 4) ? { year: undefined } : {})}
                <span>{formatDayLong(date).split(',')[0]}</span>
                <span>{entries.length} {entries.length === 1 ? 'note' : 'notes'}</span>
              </h2>
              <div className="jentries">
                {entries.map((e) => (
                  <article
                    key={e.id}
                    id={`entry-${e.id}`}
                    className={e.pinned ? 'jcard pin' : 'jcard'}
                  >
                    <div className="meta">
                      <time dateTime={e.at}>{timeOfDay(e.at)}</time>
                      <span>{wordCount(e.body)} words</span>
                      {e.updatedAt !== e.createdAt && <span>edited</span>}
                      <div className="jacts">
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Edit the note written at ${timeOfDay(e.at)}`}
                          aria-expanded={editing === e.id}
                          onClick={() => setEditing(editing === e.id ? null : e.id)}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Pin the note from ${formatDay(date)}`}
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
                            dropDraft(`edit:${e.id}`)
                            toast.show('Note deleted', () => addEntry(e))
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {(e.place || e.weather) && (
                      <p className="jwhere">
                        {e.place && (
                          <span><MapPin size={13} aria-hidden="true" /><Marked text={e.place} query={query} /></span>
                        )}
                        {e.weather && (
                          <span><CloudSun size={13} aria-hidden="true" /><Marked text={e.weather} query={query} /></span>
                        )}
                      </p>
                    )}

                    {editing === e.id ? (
                      <EntryEditor entry={e} onDone={() => setEditing(null)} />
                    ) : (
                      // The note is read as text. A pointer can still open it by clicking
                      // it; the keyboard and screen readers use the pencil above.
                      <div className="jbody" onClick={() => !window.getSelection()?.toString() && setEditing(e.id)}>
                        <Marked text={readingBody(e.body)} query={query} />
                      </div>
                    )}

                    {e.photos && e.photos.length > 0 && editing !== e.id && (
                      <NoteAttachments files={e.photos} about={`the note of ${formatDay(date)}, ${timeOfDay(e.at)}`} />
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
  )
}

/** One entry, opened for rewriting. Saving keeps the time it was written. */
function EntryEditor({ entry, onDone }: { entry: JournalEntry; onDone: () => void }) {
  const { updateEntry } = useStore()
  const [draft, setDraft, clearDraft] = useDraft(`edit:${entry.id}`, entry.body)
  const box = useRef<HTMLTextAreaElement>(null)
  const dictation = useDictation(box, draft, setDraft)
  // What the note holds now, less any taken off here; and what is added.
  const [held, setHeld] = useState(entry.photos ?? [])
  const attachments = useAttachments(held.length)
  const drop = useDropFiles(attachments)

  // Opening a note to rewrite it puts the caret after the last word, where
  // more is most often added, rather than before the first.
  useEffect(() => {
    const el = box.current
    if (el && document.activeElement === el) el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  async function commit() {
    const said = dictation.finish().trim()
    const added = await attachments.keep()
    if (!added) return
    const files = [...held, ...added]
    // Emptied text is kept only when the note still carries something.
    const body = said || (files.length ? '' : entry.body)
    const filesChanged = added.length > 0 || held.length !== (entry.photos?.length ?? 0)
    clearDraft()
    onDone()
    if (body === entry.body && !filesChanged) return
    updateEntry(entry.id, (old) => ({
      ...old,
      body,
      tags: extractTags(body),
      updatedAt: new Date().toISOString(),
      ...(filesChanged ? { photos: files } : {}),
    }))
  }

  function discard() {
    dictation.cancel()
    clearDraft()
    onDone()
  }

  return (
    <div className={drop.over ? 'compose dropping' : 'compose'} {...drop.handlers}>
      <textarea
        ref={box}
        autoFocus
        aria-label="Edit this note"
        value={draft}
        onChange={(ev) => setDraft(ev.target.value)}
        onPaste={drop.onPaste}
        onKeyDown={(ev) => {
          if (ev.key === 'Escape') discard()
          if (isSaveKey(ev)) {
            ev.preventDefault()
            void commit()
          }
        }}
      />
      <AttachmentList
        pending={attachments.items}
        held={held}
        onDropHeld={(id) => setHeld((h) => h.filter((r) => r.id !== id))}
        onDropPending={attachments.remove}
      />
      <TagPicker text={draft} setText={setDraft} />
      <div className="foot">
        <DictationHint dictation={dictation}>{['Esc discards.', saveHint()].filter(Boolean).join(' ')}</DictationHint>
        <div className="row">
          <AttachButton attachments={attachments} />
          <DictateButton dictation={dictation} />
          <button type="button" className="ghost" onClick={discard}>Cancel</button>
          <button type="button" className="go" onClick={() => void commit()}>Save</button>
        </div>
      </div>
    </div>
  )
}

function Composer({ onSaved }: { onSaved: (e: JournalEntry) => void }) {
  const { addEntry } = useStore()
  const [text, setText, clearText] = useDraft('new')
  const box = useRef<HTMLTextAreaElement>(null)
  const dictation = useDictation(box, text, setText)
  const attachments = useAttachments()
  const drop = useDropFiles(attachments)
  const [saving, setSaving] = useState(false)

  async function save() {
    if (saving) return
    const body = dictation.finish().trim()
    if (!body && !attachments.items.length) return
    setSaving(true)
    const files = await attachments.keep()
    setSaving(false)
    if (!files) return
    const entry = newEntry(new Date(), body, { date: todayKey(), ...(files.length ? { photos: files } : {}) })
    addEntry(entry)
    attachments.clear()
    clearText()
    onSaved(entry)
    box.current?.focus()
  }

  return (
    <div className={drop.over ? 'compose dropping' : 'compose'} {...drop.handlers}>
      <textarea
        ref={box}
        id="journal-new"
        aria-label="Write a new note"
        placeholder="Write. #tags file it; the search finds the rest."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={drop.onPaste}
        onKeyDown={(e) => {
          if (isSaveKey(e)) {
            e.preventDefault()
            void save()
          }
          if (e.key === 'Escape' && dictation.listening) dictation.stop()
        }}
      />
      <AttachmentList pending={attachments.items} onDropPending={attachments.remove} />
      <TagPicker text={text} setText={setText} />
      <div className="foot">
        <DictationHint dictation={dictation}>
          {['A #tag files it.', saveHint()].filter(Boolean).join(' ')}
        </DictationHint>
        <div className="row">
          <AttachButton attachments={attachments} />
          <DictateButton dictation={dictation} />
          <button
            type="button"
            className="go"
            disabled={saving || (!text.trim() && !dictation.heard && !attachments.items.length)}
            onClick={() => void save()}
          >
            Save note
          </button>
        </div>
      </div>
    </div>
  )
}
