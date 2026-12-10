import { describe, expect, it } from 'vitest'
import { freshWords, insertDictation, shapeSpeech } from '../../src/lib/dictation'
import { extractTags } from '../../src/lib/journal'

describe('spoken marks', () => {
  it('writes punctuation against the word before it', () => {
    expect(shapeSpeech('sixteen rounds comma then reading full stop')).toBe('sixteen rounds, then reading.')
    expect(shapeSpeech('was it enough question mark')).toBe('was it enough?')
    expect(shapeSpeech('what a morning exclamation mark')).toBe('what a morning!')
    expect(shapeSpeech('three things colon japa semicolon reading')).toBe('three things: japa; reading')
    expect(shapeSpeech('japa semi colon reading fullstop')).toBe('japa; reading.')
  })

  it('breaks lines and paragraphs', () => {
    expect(shapeSpeech('first new line second new paragraph third')).toBe('first\nsecond\n\nthird')
    expect(shapeSpeech('first newline second')).toBe('first\nsecond')
  })

  it('files a spoken hashtag as a tag', () => {
    expect(shapeSpeech('a good day hashtag Japa')).toBe('a good day #japa')
    expect(shapeSpeech('hash tag kirtan')).toBe('#kirtan')
    expect(shapeSpeech('# reading')).toBe('#reading')
  })

  it('leaves "period" as a word, since a difficult period is the likelier meaning', () => {
    expect(shapeSpeech('a difficult period')).toBe('a difficult period')
  })

  it('does not take a mark out of a longer word', () => {
    expect(shapeSpeech('the colonel counted commas and full stops')).toBe('the colonel counted commas and full stops')
  })

  it('tidies the spaces a recogniser leaves', () => {
    expect(shapeSpeech('  morning   japa  ')).toBe('morning japa')
  })
})

describe('writing what was heard into a note', () => {
  it('opens an empty note with a capital', () => {
    expect(insertDictation('', 0, 'today I chanted sixteen rounds full stop')).toEqual({
      text: 'Today I chanted sixteen rounds.',
      caret: 31,
    })
  })

  it('spaces each phrase from the last, and capitalises a new sentence', () => {
    const first = insertDictation('', 0, 'morning japa full stop')
    const second = insertDictation(first.text, first.caret, 'then reading')
    expect(second.text).toBe('Morning japa. Then reading')
    const third = insertDictation(second.text, second.caret, 'in the evening')
    expect(third.text).toBe('Morning japa. Then reading in the evening')
  })

  it('puts a spoken mark against the word before it, even across phrases', () => {
    expect(insertDictation('Then reading ', 13, 'comma slowly').text).toBe('Then reading, slowly')
    expect(insertDictation('Then reading', 12, 'full stop').text).toBe('Then reading.')
  })

  it('writes at the caret and leaves the words after it spaced', () => {
    const { text, caret } = insertDictation('Morning. Evening.', 8, 'a walk full stop')
    expect(text).toBe('Morning. A walk. Evening.')
    expect(caret).toBe(16)
    expect(insertDictation('Morning evening', 8, 'and').text).toBe('Morning and evening')
    expect(insertDictation('Morningevening', 7, 'and').text).toBe('Morning and evening')
  })

  it('starts each line and paragraph with a capital', () => {
    expect(insertDictation('', 0, 'japa new paragraph reading new line kirtan').text).toBe('Japa\n\nReading\nKirtan')
  })

  it('keeps a capital the recogniser gave a name, and adds none mid-sentence', () => {
    expect(insertDictation('', 0, 'chanting with Krishna das').text).toBe('Chanting with Krishna das')
    expect(insertDictation('We sang', 7, 'hare krishna').text).toBe('We sang hare krishna')
  })

  it('files a spoken tag the way a typed one is filed', () => {
    const { text } = insertDictation('Sixteen rounds.', 15, 'hashtag japa')
    expect(text).toBe('Sixteen rounds. #japa')
    expect(extractTags(text)).toEqual(['japa'])
    expect(insertDictation('', 0, 'sixteen rounds full stop hashtag japa', { pause: true }).text).toBe('Sixteen rounds. #japa')
  })

  it('changes nothing when nothing was heard', () => {
    expect(insertDictation('Kept.', 5, '   ')).toEqual({ text: 'Kept.', caret: 5 })
  })

  it('keeps a stale caret inside the note', () => {
    expect(insertDictation('Kept.', 99, 'more').text).toBe('Kept. More')
    expect(insertDictation('Kept.', -4, 'first').text).toBe('First Kept.')
  })
})

describe('repeats from Chrome on Android', () => {
  it('keeps only what a growing result adds', () => {
    expect(freshWords('hare krishna', 'hare krishna hare rama')).toBe('hare rama')
  })

  it('drops a result sent twice', () => {
    expect(freshWords('hare krishna', 'Hare Krishna')).toBe('')
  })

  it('treats a result that does not repeat the last one as new', () => {
    expect(freshWords('hare krishna', 'then reading')).toBe('then reading')
    expect(freshWords('', 'then reading')).toBe('then reading')
  })

  it('only counts a repeat that ends where a word ends', () => {
    expect(freshWords('the', 'there was kirtan')).toBe('there was kirtan')
  })

  it('keeps the punctuation a repeat runs into', () => {
    expect(freshWords('hello', 'hello, world')).toBe(', world')
  })
})

describe('a pause ends a sentence', () => {
  it('puts a full stop where the speaker paused, and a capital after it', () => {
    let note = insertDictation('', 0, 'chanted sixteen rounds this morning', { pause: true })
    expect(note.text).toBe('Chanted sixteen rounds this morning.')
    note = insertDictation(note.text, note.caret, 'then heard a class on the Gita', { pause: true })
    expect(note.text).toBe('Chanted sixteen rounds this morning. Then heard a class on the Gita.')
  })

  it('asks when the sentence opens like a question', () => {
    expect(insertDictation('', 0, 'why was the morning so slow', { pause: true }).text).toBe('Why was the morning so slow?')
    expect(insertDictation('', 0, 'it rained full stop did I still go', { pause: true }).text).toBe('It rained. Did I still go?')
    expect(insertDictation('', 0, 'whatever happens keep chanting', { pause: true }).text).toBe('Whatever happens keep chanting.')
  })

  it('leaves a phrase that already ends in a mark', () => {
    expect(insertDictation('', 0, 'first comma', { pause: true }).text).toBe('First,')
    expect(insertDictation('', 0, 'Was it enough?', { pause: true }).text).toBe('Was it enough?')
    expect(insertDictation('', 0, 'three things colon', { pause: true }).text).toBe('Three things:')
    expect(insertDictation('', 0, 'one line new line', { pause: true }).text).toBe('One line\n')
  })

  it('ends a sentence after a tag without taking the stop into it', () => {
    const { text } = insertDictation('', 0, 'a good day hashtag japa', { pause: true })
    expect(text).toBe('A good day #japa.')
    expect(extractTags(text)).toEqual(['japa'])
    expect(insertDictation('', 0, 'sixteen rounds full stop hashtag japa', { pause: true }).text).toBe('Sixteen rounds. #japa')
  })

  it('carries on into the rest of a line when spoken into the middle of it', () => {
    expect(insertDictation('Morning  and evening.', 8, 'japa', { pause: true }).text).toBe('Morning japa and evening.')
    expect(insertDictation('First.\nSecond.', 6, 'and more', { pause: true }).text).toBe('First. And more.\nSecond.')
  })

  it('takes more spoken marks', () => {
    expect(shapeSpeech('japa dash sixteen rounds')).toBe('japa – sixteen rounds')
    expect(shapeSpeech('a quiet day open bracket mostly close bracket')).toBe('a quiet day (mostly)')
    expect(shapeSpeech('and then dot dot dot')).toBe('and then…')
    expect(shapeSpeech('done full-stop')).toBe('done.')
  })
})
