import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { addTag, cleanTag, dropTag, extractTags, tagCounts } from '../lib/journal'
import { useStore } from '../state/store'

/** How many of the tags already in use are offered beside a note's own. */
const OFFERED = 8

/**
 * The tags of the note being written, and the ones most used before, as
 * switches. A tag is still the #word in the note: picking one writes it in,
 * unpicking takes it out, and typing # by hand does the same.
 */
export function TagPicker({ text, setText }: { text: string; setText: (next: string) => void }) {
  const { journal } = useStore()
  const [typed, setTyped] = useState('')
  const mine = extractTags(text)
  const known = useMemo(() => tagCounts(journal).map((t) => t.tag), [journal])
  const offered = [...mine, ...known.filter((t) => !mine.includes(t)).slice(0, OFFERED)]
  const fresh = cleanTag(typed)

  function add() {
    if (!fresh) return
    setText(addTag(text, fresh))
    setTyped('')
  }

  return (
    <div className="tagpick" role="group" aria-label="Tags for this note">
      {offered.map((tag) => {
        const on = mine.includes(tag)
        return (
          <button
            key={tag}
            type="button"
            className="tag"
            aria-pressed={on}
            title={on ? `Take #${tag} off this note` : `File this note under #${tag}`}
            onClick={() => setText(on ? dropTag(text, tag) : addTag(text, tag))}
          >
            #{tag}
          </button>
        )
      })}
      <span className="tagAdd">
        <span aria-hidden="true">#</span>
        <input
          aria-label="New tag"
          placeholder={offered.length ? 'another' : 'add a tag'}
          value={typed}
          enterKeyHint="done"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || (e.key === ' ' && fresh)) {
              e.preventDefault()
              add()
            }
          }}
        />
        {fresh && (
          <button type="button" className="ghost mini" aria-label={`Add #${fresh}`} onClick={add}>
            <Plus size={15} aria-hidden="true" />
          </button>
        )}
      </span>
    </div>
  )
}
