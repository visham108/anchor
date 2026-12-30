import type { CSSProperties, ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * A card that opens and folds. Its header is one button — the whole row is
 * the place to tap — and carries a line that says where the card stands, so
 * a folded page still reads as the day it records.
 */
export function Fold({
  id, title, summary, open, onToggle, lead, className, style, cat, heading: Heading = 'h3', children,
}: {
  id: string
  title: ReactNode
  summary?: ReactNode
  open: boolean
  onToggle: () => void
  /** Drawn before the title, such as a group's ring. */
  lead?: ReactNode
  className?: string
  style?: CSSProperties
  /** A time-box group's category, for the page to find the group by. */
  cat?: string
  /** A card that is a section of its own, not one card of a section, takes h2. */
  heading?: 'h2' | 'h3'
  children: ReactNode
}) {
  const cls = ['fold', className, open ? '' : 'shut'].filter(Boolean).join(' ')
  return (
    <section id={id} data-cat={cat} className={cls} style={style} aria-labelledby={`${id}-h`}>
      <header className={lead ? 'chead' : 'chead bare'}>
        {lead}
        <Heading id={`${id}-h`} className="foldH">
          <button
            type="button"
            className="cToggle"
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={onToggle}
          >
            {title}
          </button>
        </Heading>
        {summary != null && <span className="lab">{summary}</span>}
        <ChevronDown className="cChev" size={20} aria-hidden="true" />
      </header>
      <div className="foldBody" id={`${id}-body`} hidden={!open}>
        {children}
      </div>
    </section>
  )
}
