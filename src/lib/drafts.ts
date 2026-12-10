import { useCallback, useState } from 'react'

/**
 * Text being written, kept for the life of the tab.
 *
 * A note half-written is lost to nothing more than opening another page, a
 * jump from the palette, or a phone discarding the tab while you answer a
 * message. Each field keeps its words under its own key until they are saved
 * or discarded: `new` for the Journal's composer, `note:<date>` for a day's
 * note, `edit:<id>` for a note being rewritten.
 */
const PREFIX = 'anchor-draft:'

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
}

function write(key: string, text: string): void {
  try {
    if (text) sessionStorage.setItem(PREFIX + key, text)
    else sessionStorage.removeItem(PREFIX + key)
  } catch {
    // Storage refused: the draft lives as long as the page, as before.
  }
}

/** A text field's value, backed by the tab's storage. `initial` is used when nothing is kept. */
export function useDraft(key: string, initial = ''): [string, (t: string) => void, () => void] {
  const [text, setText] = useState(() => read(key) ?? initial)
  const set = useCallback(
    (t: string) => {
      setText(t)
      // Unchanged from where it started is not a draft.
      write(key, t === initial ? '' : t)
    },
    [key, initial],
  )
  const clear = useCallback(() => {
    setText('')
    write(key, '')
  }, [key])
  return [text, set, clear]
}

/** Forgets a draft without a component, as when a note being edited is deleted. */
export function dropDraft(key: string): void {
  write(key, '')
}

const touch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
const mac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/**
 * The one way every note field saves: Ctrl or ⌘ with Enter. Enter on its
 * own is a new line, as a phone keyboard expects; an Enter that confirms a
 * word in an input method is never a save.
 */
export function isSaveKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; nativeEvent: { isComposing?: boolean } }): boolean {
  return e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing
}

/** The shortcut as this device shows it, or nothing where there is no keyboard to press it on. */
export function saveHint(): string | null {
  if (touch()) return null
  return mac() ? '⌘⏎ saves' : 'Ctrl+Enter saves'
}
