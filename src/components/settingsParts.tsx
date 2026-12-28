import type { ReactNode } from 'react'

/** What every section of Settings is made of. */

export function sectionId(title: string): string {
  return 'set-' + title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

export function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = sectionId(title)
  return (
    <section className="block" id={id} aria-labelledby={`${id}-h`}>
      <div className="blockHead">
        <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>
        {note && <p className="cap">{note}</p>}
      </div>
      {children}
    </section>
  )
}

export function Field({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="fld">
      <span className="lab">{label}</span>
      {children}
      {note && <span className="cap">{note}</span>}
    </div>
  )
}
