import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Mic } from 'lucide-react'
import { closeSentence, freshWords, insertDictation, shapeSpeech } from '../lib/dictation'

/*
 * Speaking a note instead of typing it, through the browser's own speech
 * recogniser (the Web Speech API). Chrome, Edge and Safari have one; Firefox
 * does not, and there the button is simply absent. The recogniser belongs to
 * the browser, not to Anchor: Chrome sends the audio to Google to be heard,
 * Safari to Apple, Edge to Microsoft. Anchor is handed back words, and writes
 * them into the note at the caret as they settle.
 */

/** The part of the Web Speech API used here. TypeScript's DOM types stop short of the recogniser. */
interface Recogniser {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { resultIndex: number; results: SpeechRecognitionResultList }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecogniserClass = new () => Recogniser

function recogniserClass(): RecogniserClass | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecogniserClass; webkitSpeechRecognition?: RecogniserClass }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Chrome on Android repeats earlier words in later results, so only there are repeats taken out. */
const ANDROID = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)

/** The English the rest of Anchor formats in. A browser that refuses it gets its own default instead. */
let language = 'en-IN'

/** Runs of the recogniser in a row that may hear nothing before dictation gives up. */
const EMPTY_RUNS = 3

const PROBLEMS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked for Anchor. Allow it in the browser’s site settings, then try again.',
  'service-not-allowed': 'This browser won’t take dictation here. The microphone key on your keyboard still works.',
  'audio-capture': 'No microphone was found. Connect one, then try again.',
  network: 'Dictation needs an internet connection. Try again once you’re back online.',
  'language-not-supported': 'This browser can’t take dictation in English.',
  'no-speech': 'Nothing was heard. Try again, a little closer to the microphone.',
}
const STOPPED = 'Dictation stopped. Try again.'

/**
 * Refusals that, on a run Anchor started again by itself, mean the browser
 * will only listen when asked by a tap (Safari may), not that the microphone
 * is blocked. Dictation then simply stops, keeping everything said.
 */
const REFUSALS = new Set(['not-allowed', 'service-not-allowed'])

/** What one dictation remembers between the recogniser's runs. */
interface Session {
  /** The last final result, against which Android's repeats are taken out. */
  lastFinal: string
  /** Words heard but not settled yet. */
  heard: string
  /** Whether the current run has produced anything. */
  gotResult: boolean
  /** Runs in a row that ended having heard nothing. */
  emptyRuns: number
  /** Whether anything was written in this dictation. */
  wrote: boolean
  /** Set when unsettled words should be dropped rather than written. */
  discard: boolean
  /** Whether the browser's default language has been tried after a refusal. */
  triedDefault: boolean
  /** How many times the recogniser has been started in this dictation. */
  runs: number
}

export interface Dictation {
  /** False where the browser has no speech recogniser; draw nothing then. */
  supported: boolean
  listening: boolean
  /** Words being heard that have not settled yet: shown, not yet written. */
  heard: string
  /** Why dictation stopped, when it was not the person's doing. */
  problem: string | null
  toggle: () => void
  /** Stops listening. Words already spoken still arrive and are written. */
  stop: () => void
  /** Stops listening and drops anything not yet written. */
  cancel: () => void
  /** Stops at once, writes what was being heard, and returns the note as it now stands. */
  finish: () => string
}

/** One recogniser listens at a time: starting another note's ends this one, keeping its words. */
let active: { end: () => void } | null = null

/**
 * Dictation into one textarea. Words go in where the caret was last put, or
 * at the end if it never was, and the caret follows them.
 */
export function useDictation(
  field: RefObject<HTMLTextAreaElement | null>,
  text: string,
  setText: (next: string) => void,
): Dictation {
  const [supported] = useState(() => recogniserClass() !== null)
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  // The note as it stands. Results can come faster than React renders, so a
  // write updates this at once rather than waiting for the next render.
  const latest = useRef({ text, setText })
  useLayoutEffect(() => {
    latest.current = { text, setText }
  })

  /** Where the person last put the caret; null until they do. */
  const caret = useRef<number | null>(null)
  /** Whether the person has touched the field since the last write. */
  const moved = useRef(false)
  /** Where the caret should be shown once a write has rendered. */
  const place = useRef<number | null>(null)

  useEffect(() => {
    const el = field.current
    if (!el) return
    const note = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key === 'Tab') return
      caret.current = el.selectionEnd
      moved.current = true
      if (event.type === 'input') setProblem(null)
    }
    // A phone moves the caret after pointerup, so click and selectionchange
    // are heard too; begin() also reads the field once more before listening.
    const kinds = ['input', 'keyup', 'pointerup', 'click', 'select', 'selectionchange'] as const
    for (const kind of kinds) el.addEventListener(kind, note)
    return () => {
      for (const kind of kinds) el.removeEventListener(kind, note)
    }
  }, [field])

  useLayoutEffect(() => {
    const el = field.current
    const at = place.current
    // Used once, whatever happens: a note saved straight after a write must
    // not leave a position behind for the caret to jump to later.
    place.current = null
    if (!el || at === null || at > el.value.length) return
    if (document.activeElement === el) el.setSelectionRange(at, at)
    if (at === el.value.length) el.scrollTop = el.scrollHeight
  }, [text, field])

  // Made once: everything in here reads refs, so it never goes stale.
  const [controls] = useState(() => {
    let rec: Recogniser | null = null
    let session: Session | null = null
    let wanted = false
    let stopTimer = 0
    const me = { end: () => void finish() }

    /**
     * Writes a phrase the recogniser has finished. It ends where the speaker
     * paused, except on Android, whose results run on across pauses and are
     * ended by `close` when a run is over.
     */
    function write(words: string, pause = true): boolean {
      const { text: now, setText: set } = latest.current
      const { text: next, caret: after } = insertDictation(now, caret.current ?? now.length, words, { pause })
      return put(now, next, after, set)
    }

    /** Where the last write left the caret: a sentence is closed only there. */
    let wroteAt: number | null = null

    function close() {
      // The caret is where the words ended unless the person has put it
      // somewhere else since, and then it is not this sentence to end.
      if (wroteAt === null || caret.current !== wroteAt) return
      const { text: now, setText: set } = latest.current
      const { text: next, caret: after } = closeSentence(now, caret.current ?? now.length)
      put(now, next, after, set)
    }

    function put(now: string, next: string, after: number, set: (t: string) => void): boolean {
      if (next === now) return false
      latest.current = { text: next, setText: set }
      caret.current = after
      moved.current = false
      place.current = after
      wroteAt = after
      set(next)
      return true
    }

    /** Puts everything back as it was before listening. */
    function settle(r: Recogniser) {
      if (rec !== r) return
      rec = null
      session = null
      wanted = false
      window.clearTimeout(stopTimer)
      if (active === me) active = null
      setHeard('')
      setListening(false)
    }

    function run(r: Recogniser, s: Session): boolean {
      s.gotResult = false
      s.lastFinal = ''
      s.runs += 1
      r.lang = language
      try {
        r.start()
        return true
      } catch {
        return false
      }
    }

    function begin() {
      const Recognition = recogniserClass()
      if (!Recognition) return
      if (active && active !== me) active.end()
      if (rec) finish()
      // The field keeps its selection after the button takes focus, so read
      // where it is now if the person has touched it since the last write.
      const el = field.current
      if (el && moved.current) caret.current = el.selectionEnd

      const r = new Recognition()
      const s: Session = {
        lastFinal: '', heard: '', gotResult: false, emptyRuns: 0, wrote: false, discard: false, triedDefault: false,
        runs: 0,
      }
      r.continuous = true
      r.interimResults = true
      r.maxAlternatives = 1

      r.onresult = (event) => {
        if (rec !== r || s.discard) return
        s.gotResult = true
        s.emptyRuns = 0
        let unsettled = ''
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i]
          const said = result[0]?.transcript ?? ''
          if (!result.isFinal) {
            unsettled += said
            continue
          }
          const fresh = ANDROID ? freshWords(s.lastFinal, said) : said
          if (ANDROID) s.lastFinal = said
          if (write(fresh, !ANDROID)) s.wrote = true
        }
        s.heard = (ANDROID ? freshWords(s.lastFinal, unsettled) : unsettled).trim()
        setHeard(s.heard)
      }

      r.onerror = (event) => {
        if (rec !== r) return
        const code = event.error
        // Aborting is ours; silence is counted when the run ends.
        if (code === 'aborted' || code === 'no-speech') return
        if (code === 'language-not-supported' && !s.triedDefault) {
          s.triedDefault = true
          language = ''
          return
        }
        wanted = false
        if (s.runs > 1 && REFUSALS.has(code)) return
        setProblem(PROBLEMS[code] ?? STOPPED)
      }

      r.onend = () => {
        if (rec !== r) return
        if (!s.discard && s.heard && write(s.heard)) s.wrote = true
        else if (!s.discard && ANDROID && s.wrote) close()
        s.heard = ''
        setHeard('')
        if (!s.gotResult) s.emptyRuns += 1
        // Browsers end a run after a pause; while the person still wants to
        // speak, listening carries on, until it has heard nothing for a while.
        // A browser that will not start again unprompted just ends dictation.
        if (wanted && !document.hidden && s.emptyRuns < EMPTY_RUNS && run(r, s)) return
        if (wanted && !s.wrote && s.emptyRuns >= EMPTY_RUNS) setProblem(PROBLEMS['no-speech'])
        settle(r)
      }

      rec = r
      session = s
      wanted = true
      active = me
      setProblem(null)
      if (!run(r, s)) {
        setProblem(PROBLEMS['service-not-allowed'])
        settle(r)
        return
      }
      setListening(true)
    }

    function stop() {
      const r = rec
      if (!r) return
      wanted = false
      // The button answers at once; words still on their way land when they come.
      setListening(false)
      try {
        r.stop()
      } catch {
        // It had already ended.
      }
      window.clearTimeout(stopTimer)
      stopTimer = window.setTimeout(() => {
        if (rec !== r) return
        if (session && !session.discard) {
          if (session.heard) write(session.heard)
          else if (ANDROID && session.wrote) close()
        }
        try {
          r.abort()
        } catch {
          // It had already ended.
        }
        settle(r)
      }, 3000)
    }

    function cancel() {
      const r = rec
      if (!r) return
      if (session) session.discard = true
      wanted = false
      try {
        r.abort()
      } catch {
        // It had already ended.
      }
      settle(r)
    }

    function finish(): string {
      if (session && !session.discard) {
        if (session.heard) write(session.heard)
        else if (ANDROID && session.wrote) close()
      }
      cancel()
      return latest.current.text
    }

    return {
      stop, cancel, finish,
      toggle: () => (wanted ? stop() : begin()),
    }
  })

  // Nothing listens behind the person's back: not after the note has gone,
  // and not while the page is out of sight.
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) controls.stop()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      controls.cancel()
    }
  }, [controls])

  return {
    supported,
    listening,
    heard,
    problem,
    toggle: controls.toggle,
    stop: controls.stop,
    cancel: controls.cancel,
    finish: controls.finish,
  }
}

/** The microphone beside a note's save button. Absent where the browser cannot listen. */
export function DictateButton({ dictation }: { dictation: Dictation }) {
  if (!dictation.supported) return null
  const { listening, toggle } = dictation
  return (
    <button
      type="button"
      className={listening ? 'quiet dictate on' : 'quiet dictate'}
      aria-label={listening ? 'Stop listening' : undefined}
      title={listening ? undefined : 'Say the note instead of typing it. Your browser turns the speech into words.'}
      // Keeps the caret in the note, so the words go where it is.
      onMouseDown={(event) => event.preventDefault()}
      onClick={toggle}
    >
      {listening ? <span className="rec" aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
      {listening ? 'Stop' : 'Speak'}
    </button>
  )
}

/** The last words heard, so a long sentence does not push the buttons about. */
function lastWords(said: string, room = 90): string {
  if (said.length <= room) return said
  const cut = said.slice(-room)
  const space = cut.indexOf(' ')
  return `…${space === -1 ? cut : cut.slice(space + 1)}`
}

/**
 * Stands in for a note's hint while listening: what to say for punctuation,
 * then the words as they are heard. Says why dictation stopped if the person
 * did not stop it. A screen reader is told when listening starts and when
 * something goes wrong, not every word along the way.
 */
export function DictationHint({ dictation, children }: { dictation: Dictation; children: ReactNode }) {
  const { listening, heard, problem } = dictation
  let shown: ReactNode
  if (listening && heard) {
    shown = <span className="hint heard" aria-hidden="true">{lastWords(shapeSpeech(heard))}</span>
  } else if (listening) {
    shown = <span className="hint" aria-hidden="true">Listening. A pause ends a sentence; say “comma” or “new paragraph” as you go.</span>
  } else if (problem) {
    shown = <span className="hint problem" aria-hidden="true">{problem}</span>
  } else {
    shown = <span className="hint">{children}</span>
  }
  return (
    <>
      {shown}
      <span className="sr" role="status">
        {listening ? 'Listening. A pause ends a sentence; say comma or new paragraph as you go.' : problem ?? ''}
      </span>
    </>
  )
}
