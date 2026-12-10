/**
 * Turning what a speech recogniser hears into text a journal can keep.
 *
 * Recognisers return words, mostly without punctuation, so two things put it
 * back. A pause ends a sentence: each phrase the recogniser settles on gets a
 * full stop, or a question mark when it opens like a question, unless it
 * already ends in a mark. And marks can be spoken: "comma", "full stop",
 * "question mark", "dash", "open bracket", "new line", "new paragraph".
 * "Hashtag" files the next word as a tag, the way typing # does. A spoken
 * "period" is left as the word on purpose: in Indian English the mark is a
 * full stop, and "a difficult period" is more likely to be meant than a dot.
 */

/** Each spoken mark takes the space before it, so it sits against its word. */
const MARKS: Array<[RegExp, string]> = [
  [/[ \t]*\bnew paragraph\b[ \t]*/giu, '\n\n'],
  [/[ \t]*\bnew ?line\b[ \t]*/giu, '\n'],
  [/[ \t]*\b(?:dot dot dot|ellipsis)\b/giu, '…'],
  [/[ \t]*\bfull[ -]?stop\b/giu, '.'],
  [/[ \t]*\bquestion mark\b/giu, '?'],
  [/[ \t]*\bexclamation (?:mark|point)\b/giu, '!'],
  [/[ \t]*\bsemi ?colon\b/giu, ';'],
  [/[ \t]*\bcolon\b/giu, ':'],
  [/[ \t]*\bcomma\b/giu, ','],
  [/[ \t]*\b(?:dash|hyphen)\b[ \t]*/giu, ' – '],
  [/\bopen (?:bracket|parenthesis)\b[ \t]*/giu, '('],
  [/[ \t]*\bclose (?:bracket|parenthesis)\b/giu, ')'],
]

/** Words that open a question when they open a sentence. */
const ASKING = new Set([
  'what', 'why', 'how', 'when', 'where', 'who', 'whom', 'whose', 'which',
  'is', 'are', 'am', 'was', 'were', 'do', 'does', 'did', 'can', 'could',
  'should', 'would', 'will', 'shall', 'may', 'might', 'have', 'has', 'had',
  "isn't", "aren't", "didn't", "doesn't", "don't", "can't", "won't", "shouldn't",
])

/**
 * A phrase that ends at a pause, finished as a sentence: a question mark if
 * its last sentence opens like a question, a full stop otherwise. A phrase
 * that already ends in a mark, a tag-free bracket or a line break is left.
 */
export function endPhrase(piece: string): string {
  const s = piece.replace(/[ \t]+$/, '')
  if (!/[\p{L}\p{N}\p{M})]$/u.test(s)) return piece
  const last = s.split(/[.?!…\n]/).pop() ?? ''
  // Tags after the last sentence are a filing, not a sentence of their own.
  if (/^\s*#[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*(?:\s+#[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*)*\s*$/u.test(last)) return piece
  const first = last.trim().split(/[\s,;:]+/)[0]?.toLowerCase().replace(/[“"'(]/g, '') ?? ''
  return s + (ASKING.has(first) ? '?' : '.')
}

/** "hashtag japa", "hash tag japa" and "# japa" all become #japa. */
const SPOKEN_TAG = /(?:\bhash ?tag[ \t]+|#[ \t]*)([\p{L}\p{N}][\p{L}\p{M}\p{N}_-]*)/giu

/** One recognised phrase, with its spoken marks and tags written out. */
export function shapeSpeech(heard: string): string {
  let s = heard.replace(/[ \t]+/g, ' ')
  for (const [spoken, mark] of MARKS) s = s.replace(spoken, mark)
  s = s.replace(SPOKEN_TAG, (_, word: string) => `#${word.normalize('NFC').toLowerCase()}`)
  return s.replace(/^[ \t]+|[ \t]+$/g, '')
}

/**
 * Capital letters where a sentence starts: at the head of the note, after a
 * line break, and after . ? or !. Only lower case is ever raised, so a name
 * the recogniser capitalised mid-sentence keeps its capital.
 */
function capitalise(before: string, piece: string): string {
  const tail = before.replace(/[ \t]+$/, '')
  let sentence = tail === '' || /[.?!\n]$/.test(tail)
  let word = before === '' || /\s$/.test(before)
  let out = ''
  for (const ch of piece) {
    if (/\p{L}/u.test(ch)) {
      out += sentence && word ? ch.toUpperCase() : ch
      sentence = false
      word = false
      continue
    }
    out += ch
    if (/[.?!\n]/.test(ch)) sentence = true
    else if (!/[ \t]/.test(ch)) sentence = false
    word = /\s/.test(ch)
  }
  return out
}

/**
 * Writes a phrase into the note at the caret, spaced and capitalised as if it
 * had been typed there. Returns the new text and where the caret goes next.
 */
export function insertDictation(
  text: string, at: number, heard: string, { pause = false }: { pause?: boolean } = {},
): { text: string; caret: number } {
  const pos = Math.max(0, Math.min(text.length, at))
  let before = text.slice(0, pos)
  const after = text.slice(pos)
  let piece = shapeSpeech(heard)
  if (!piece) return { text, caret: pos }
  // A pause ends the sentence only at the end of a line: spoken into the
  // middle of one, the words carry on into what follows.
  if (pause && /^[ \t]*(?:\n|$)/.test(after)) piece = endPhrase(piece)

  if (/^[,.?!;:…)\n]/.test(piece)) before = before.replace(/[ \t]+$/, '')
  else if (before && !/\s$/.test(before)) piece = ` ${piece}`
  piece = capitalise(before, piece)
  if (after && !/^[\s,.?!;:…)]/.test(after) && !/\s$/.test(piece)) piece = `${piece} `

  return { text: before + piece + after, caret: before.length + piece.length }
}

/**
 * Ends the sentence at the caret, as a pause would have, when nothing follows
 * it on the line. For a recogniser whose results do not mark the pauses.
 */
export function closeSentence(text: string, at: number): { text: string; caret: number } {
  const pos = Math.max(0, Math.min(text.length, at))
  const after = text.slice(pos)
  if (!/^[ \t]*(?:\n|$)/.test(after)) return { text, caret: pos }
  const ended = endPhrase(text.slice(0, pos))
  return { text: ended + after, caret: ended.length }
}

/**
 * What a final result adds to the one before it. Chrome on Android can repeat
 * everything said so far in each new result, or send the same result twice,
 * and only the new words belong in the note. A result that does not begin
 * with the last one is new throughout.
 */
export function freshWords(previous: string, next: string): string {
  const p = previous.trim()
  const n = next.trim()
  if (!p) return n
  if (!n.toLowerCase().startsWith(p.toLowerCase())) return n
  const rest = n.slice(p.length)
  // A repeat has to end where a word ends: "the" does not repeat in "there".
  if (rest === '' || /^[\s,.?!;:]/.test(rest)) return rest.trim()
  return n
}
