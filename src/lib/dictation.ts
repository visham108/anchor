/**
 * Turning what a speech recogniser hears into text a journal can keep.
 *
 * Recognisers return words, mostly without punctuation, so the few marks a
 * note needs can be spoken: "comma", "full stop", "question mark", "new line",
 * "new paragraph". "Hashtag" files the next word as a tag, the way typing #
 * does. A spoken "period" is left as the word on purpose: in Indian English the
 * mark is a full stop, and "a difficult period" is more likely to be meant than
 * a dot.
 */

/** Each spoken mark takes the space before it, so it sits against its word. */
const MARKS: Array<[RegExp, string]> = [
  [/[ \t]*\bnew paragraph\b[ \t]*/giu, '\n\n'],
  [/[ \t]*\bnew ?line\b[ \t]*/giu, '\n'],
  [/[ \t]*\bfull ?stop\b/giu, '.'],
  [/[ \t]*\bquestion mark\b/giu, '?'],
  [/[ \t]*\bexclamation (?:mark|point)\b/giu, '!'],
  [/[ \t]*\bsemi ?colon\b/giu, ';'],
  [/[ \t]*\bcolon\b/giu, ':'],
  [/[ \t]*\bcomma\b/giu, ','],
]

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
export function insertDictation(text: string, at: number, heard: string): { text: string; caret: number } {
  const pos = Math.max(0, Math.min(text.length, at))
  let before = text.slice(0, pos)
  const after = text.slice(pos)
  let piece = shapeSpeech(heard)
  if (!piece) return { text, caret: pos }

  if (/^[,.?!;:\n]/.test(piece)) before = before.replace(/[ \t]+$/, '')
  else if (before && !/\s$/.test(before)) piece = ` ${piece}`
  piece = capitalise(before, piece)
  if (after && !/^[\s,.?!;:]/.test(after) && !/\s$/.test(piece)) piece = `${piece} `

  return { text: before + piece + after, caret: before.length + piece.length }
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
