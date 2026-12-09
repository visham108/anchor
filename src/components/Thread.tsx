import { useRef, useState } from 'react'

/** The minimum sits two thirds of the way along, so every row's knot lines up. */
const REACH = 1.5
/** A box asked for nothing still gets a thread an hour long. */
const RESTING_SPAN = 60
const SNAP = 5

/**
 * One box's time, drawn as a thread. The coloured part is what has been
 * given, the knot is the minimum, gold is anything beyond it, and the bead is
 * where you are. Drag along it, or tap a point, to set the minutes.
 *
 * It is a shortcut for a pointer and nothing more: the number beside it is the
 * field a keyboard or a screen reader uses, so the thread is hidden from both
 * rather than offering the same control twice.
 */
export function Thread({ value, target, onSet }: {
  value: number
  target: number
  onSet: (minutes: number) => void
}) {
  const span = target > 0 ? target * REACH : RESTING_SPAN
  const knot = target > 0 ? 1 / REACH : 0
  const at = Math.min(1, value / span)
  const ref = useRef<HTMLSpanElement>(null)
  const press = useRef<{ x: number; y: number; id: number; touch: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)

  function minutesAt(clientX: number): number {
    const box = ref.current?.getBoundingClientRect()
    if (!box || box.width === 0) return value
    const f = Math.min(1, Math.max(0, (clientX - box.left) / box.width))
    const n = Math.round((f * span) / SNAP) * SNAP
    // A little pull towards the knot, so the minimum is easy to land on.
    if (target > 0 && Math.abs(n - target) <= span * 0.035) return target
    return n
  }

  function begin(e: React.PointerEvent<HTMLSpanElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    onSet(minutesAt(e.clientX))
  }

  return (
    <span
      ref={ref}
      className={[
        'thread',
        value === 0 ? 'zero' : '',
        value > target ? 'past' : '',
        dragging ? 'drag' : '',
      ].filter(Boolean).join(' ')}
      aria-hidden="true"
      style={{
        ['--at' as string]: at.toFixed(4),
        ['--k' as string]: knot.toFixed(4),
        ['--to' as string]: Math.min(at, knot).toFixed(4),
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const touch = e.pointerType !== 'mouse'
        press.current = { x: e.clientX, y: e.clientY, id: e.pointerId, touch }
        // A finger may only be on its way down the page; wait to see which way it goes.
        if (!touch) begin(e)
      }}
      onPointerMove={(e) => {
        const p = press.current
        if (!p || p.id !== e.pointerId) return
        if (dragging) {
          onSet(minutesAt(e.clientX))
          return
        }
        const dx = Math.abs(e.clientX - p.x)
        if (dx > 6 && dx > Math.abs(e.clientY - p.y)) begin(e)
      }}
      onPointerUp={(e) => {
        const p = press.current
        // A tap that never moved sets the point it landed on.
        if (p && p.touch && !dragging) onSet(minutesAt(e.clientX))
        press.current = null
        setDragging(false)
      }}
      onPointerCancel={() => {
        press.current = null
        setDragging(false)
      }}
    >
      <i className="ln" />
      <i className="fl" />
      {value > target && <i className="ov" />}
      {target > 0 && <i className="kn" />}
      <i className="bd" />
    </span>
  )
}
