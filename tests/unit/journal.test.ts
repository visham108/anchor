import { describe, expect, it } from 'vitest'
import {
  addTag, cleanTag, dropTag, extractTags, groupByDay, highlight, longestWritingRun, newEntry, quickRanges,
  searchEntries, tagCounts, tagsAtoZ, tagsMatching, wordCount, writingHeat, writingStreak,
} from '../../src/lib/journal'
import type { JournalEntry } from '../../src/lib/types'

function entry(date: string, body: string, at = `${date}T09:00:00.000Z`): JournalEntry {
  return {
    id: `${date}-${body.slice(0, 6)}`,
    at,
    date,
    title: '',
    body,
    tags: extractTags(body),
    mood: null,
    pinned: false,
    createdAt: at,
    updatedAt: at,
  }
}

describe('tags', () => {
  it('reads #tags out of the body, lowercased and once each', () => {
    expect(extractTags('A long #Japa morning. More #japa, and #seva too.')).toEqual(['japa', 'seva'])
  })

  it('takes letters, numbers, hyphens and underscores', () => {
    expect(extractTags('#bg-1-2-3 #chapter_4 #2026')).toEqual(['bg-1-2-3', 'chapter_4', '2026'])
  })

  it('leaves a bare hash and a mid-word hash alone', () => {
    expect(extractTags('# nothing, and C#, and a#b')).toEqual([])
  })

  it('counts tags across entries, commonest first', () => {
    const list = [entry('2026-01-01', '#japa'), entry('2026-01-02', '#japa #seva'), entry('2026-01-03', '#seva')]
    expect(tagCounts(list)).toEqual([
      { tag: 'japa', count: 2 },
      { tag: 'seva', count: 2 },
    ])
  })

  it('lists every tag by name, counts kept', () => {
    const list = [entry('2026-01-01', '#zen #arati'), entry('2026-01-02', '#zen #japa'), entry('2026-01-03', '#zen')]
    expect(tagsAtoZ(tagCounts(list))).toEqual([
      { tag: 'arati', count: 1 },
      { tag: 'japa', count: 1 },
      { tag: 'zen', count: 3 },
    ])
  })

  it('narrows tags to those holding any word of the search, accents and case aside', () => {
    const tags = [{ tag: 'sevā-notes' }, { tag: 'japa' }, { tag: 'reading' }, { tag: 'sevaandsadhana' }]
    expect(tagsMatching(tags, 'SEVA')).toEqual([{ tag: 'sevā-notes' }, { tag: 'sevaandsadhana' }])
    expect(tagsMatching(tags, 'japa read')).toEqual([{ tag: 'japa' }, { tag: 'reading' }])
    expect(tagsMatching(tags, '#japa')).toEqual([{ tag: 'japa' }])
    expect(tagsMatching(tags, '  ')).toBe(tags)
    expect(tagsMatching(tags, 'kirtan')).toEqual([])
  })
})

describe('search', () => {
  const list = [
    entry('2026-03-01', 'Woke at four and chanted sixteen rounds. #japa'),
    entry('2026-03-04', 'Read the Nectar of Instruction. #reading'),
    entry('2026-04-10', 'A long day of sevā and no reading at all. #seva'),
  ]

  it('returns everything when nothing is asked', () => {
    expect(searchEntries(list, {})).toHaveLength(3)
  })

  it('narrows with each extra word rather than widening', () => {
    expect(searchEntries(list, { text: 'reading' })).toHaveLength(2)
    expect(searchEntries(list, { text: 'reading nectar' })).toHaveLength(1)
  })

  it('matches a tag written with or without its hash', () => {
    expect(searchEntries(list, { text: '#japa' })).toHaveLength(1)
    expect(searchEntries(list, { text: 'japa' })).toHaveLength(1)
  })

  it('requires every chosen tag, not any of them', () => {
    expect(searchEntries(list, { tags: ['seva'] })).toHaveLength(1)
    expect(searchEntries(list, { tags: ['seva', 'japa'] })).toHaveLength(0)
  })

  it('bounds by date inclusively', () => {
    expect(searchEntries(list, { from: '2026-03-04', to: '2026-04-10' })).toHaveLength(2)
    expect(searchEntries(list, { from: '2026-03-02', to: '2026-03-03' })).toHaveLength(0)
  })

  it('is case-blind', () => {
    expect(searchEntries(list, { text: 'NECTAR' })).toHaveLength(1)
  })
})

describe('highlight', () => {
  it('splits a match out without touching the rest', () => {
    expect(highlight('Read the book', 'book')).toEqual([
      { text: 'Read the ', hit: false },
      { text: 'book', hit: true },
    ])
  })

  it('merges overlapping matches so nothing is doubled', () => {
    const segs = highlight('reading', 'read reading')
    expect(segs.map((s) => s.text).join('')).toBe('reading')
    expect(segs.filter((s) => s.hit)).toHaveLength(1)
  })

  it('always reassembles into the original text', () => {
    const text = 'Japa, then reading, then japa again.'
    for (const q of ['', 'japa', 'japa reading', 'xyz']) {
      expect(highlight(text, q).map((s) => s.text).join('')).toBe(text)
    }
  })
})

describe('grouping and runs', () => {
  it('groups by day, newest day first and newest entry first in a day', () => {
    const list = [
      entry('2026-05-01', 'morning', '2026-05-01T04:00:00.000Z'),
      entry('2026-05-02', 'later', '2026-05-02T22:00:00.000Z'),
      entry('2026-05-01', 'evening', '2026-05-01T20:00:00.000Z'),
    ]
    const days = groupByDay(list)
    expect(days.map((d) => d.date)).toEqual(['2026-05-02', '2026-05-01'])
    expect(days[1].entries.map((e) => e.body)).toEqual(['evening', 'morning'])
  })

  it('runs the other way when asked: first day first, first note first', () => {
    const list = [
      entry('2026-05-01', 'morning', '2026-05-01T04:00:00.000Z'),
      entry('2026-05-02', 'later', '2026-05-02T22:00:00.000Z'),
      entry('2026-05-01', 'evening', '2026-05-01T20:00:00.000Z'),
    ]
    const days = groupByDay(list, 'oldest')
    expect(days.map((d) => d.date)).toEqual(['2026-05-01', '2026-05-02'])
    expect(days[0].entries.map((e) => e.body)).toEqual(['morning', 'evening'])
  })

  it('counts the current streak back from today, and from yesterday', () => {
    const list = ['2026-06-08', '2026-06-07', '2026-06-06'].map((d) => entry(d, 'x'))
    expect(writingStreak(list, '2026-06-08')).toBe(3)
    // Today is still open, so a gap of one day does not break the run.
    expect(writingStreak(list, '2026-06-09')).toBe(3)
    expect(writingStreak(list, '2026-06-10')).toBe(0)
  })

  it('finds the longest run ever, and where it was', () => {
    const list = ['2026-01-01', '2026-01-02', '2026-01-09', '2026-01-10', '2026-01-11']
      .map((d) => entry(d, 'x'))
    expect(longestWritingRun(list)).toEqual({ days: 3, from: '2026-01-09', to: '2026-01-11' })
    expect(longestWritingRun([])).toBeNull()
  })

  it('counts two entries on one day as one day of the run', () => {
    const list = [entry('2026-02-01', 'a'), entry('2026-02-01', 'b'), entry('2026-02-02', 'c')]
    expect(longestWritingRun(list)?.days).toBe(2)
  })

  it('fills every day of the heat range, gaps included', () => {
    const heat = writingHeat([entry('2026-07-03', 'x'), entry('2026-07-03', 'y')], '2026-07-01', '2026-07-05')
    expect(heat).toHaveLength(5)
    expect(heat.map((d) => d.count)).toEqual([0, 0, 2, 0, 0])
  })
})

describe('newEntry', () => {
  it('stamps the local day, not the UTC one', () => {
    // 2026-03-15 23:30 local is the 15th here and the 16th in UTC for IST.
    const at = new Date(2026, 2, 15, 23, 30)
    expect(newEntry(at, 'late').date).toBe('2026-03-15')
  })

  it('carries the tags it found in the body', () => {
    expect(newEntry(new Date(), 'a #tag and another #one').tags).toEqual(['tag', 'one'])
  })

  it('counts words, and nothing for empty', () => {
    expect(wordCount('  three  small words ')).toBe(3)
    expect(wordCount('   ')).toBe(0)
  })
})

describe('accents', () => {
  it('keeps combining marks inside a tag, and stores one spelling', () => {
    const decomposed = 'sevā' // a + combining macron
    expect(extractTags(`#${decomposed} and #Sevā`)).toEqual(['sevā'])
  })

  it('finds sevā when searching for seva, and seva when searching for sevā', () => {
    const e = [entry('2026-01-01', 'Morning sevā at the temple'), entry('2026-01-02', 'plain seva')]
    expect(searchEntries(e, { text: 'seva' })).toHaveLength(2)
    expect(searchEntries(e, { text: 'sevā' })).toHaveLength(2)
  })

  it('marks the whole accented word, mark included', () => {
    const segs = highlight('Morning sevā here', 'seva')
    expect(segs.filter((s) => s.hit).map((s) => s.text)).toEqual(['sevā'])
    const nfd = highlight('Morning sevā here', 'seva')
    expect(nfd.filter((s) => s.hit).map((s) => s.text.normalize('NFC'))).toEqual(['sevā'])
    expect(nfd.map((s) => s.text).join('')).toBe('Morning sevā here')
  })

  it('filters by a tag whatever its spelling', () => {
    const e = [{ ...entry('2026-01-01', 'x'), tags: ['seva\u0304'] }]
    expect(searchEntries(e, { tags: ['Sevā'] })).toHaveLength(1)
  })
})

describe('tags picked rather than typed', () => {
  it('starts a line of tags under the words, then joins it', () => {
    let body = addTag('A quiet morning.', 'Japa')
    expect(body).toBe('A quiet morning.\n#japa ')
    body = addTag(body, '#sevā')
    expect(body).toBe('A quiet morning.\n#japa #sevā ')
    expect(extractTags(body)).toEqual(['japa', 'sevā'])
  })

  it('writes a tag into an empty note, and never twice', () => {
    expect(addTag('', 'reading')).toBe('#reading ')
    expect(addTag('Read with the #Reading group', 'reading')).toBe('Read with the #Reading group')
    expect(addTag('words', '  ')).toBe('words')
  })

  it('takes a tag off a line of tags, and the line when it is the last', () => {
    expect(dropTag('A quiet morning.\n#japa #sevā', 'japa')).toBe('A quiet morning.\n#sevā')
    expect(dropTag('A quiet morning.\n#japa', 'japa')).toBe('A quiet morning.')
  })

  it('keeps the word when the tag sits inside a sentence', () => {
    expect(dropTag('A morning of #japa and #kirtan.', 'japa')).toBe('A morning of japa and #kirtan.')
    expect(dropTag('#Japa first, then #japanese class', 'japa')).toBe('Japa first, then #japanese class')
  })

  it('reads a typed tag the way the note does', () => {
    expect(cleanTag('#Sevā ')).toBe('sevā')
    expect(cleanTag('kirtan, japa')).toBe('kirtan')
    expect(cleanTag('#')).toBe('')
  })
})

describe('quick stretches', () => {
  const list = [
    entry('2024-12-13', 'two years back'),
    entry('2025-03-02', 'spring'),
    entry('2025-12-13', 'a year back'),
    entry('2026-11-20', 'last month'),
    entry('2026-12-08', 'this week'),
    entry('2026-12-13', 'today'),
  ]
  const today = '2026-12-13'

  it('offers any time, the past week and month, this day, and each year, with counts', () => {
    const r = quickRanges(list, today)
    expect(r.map((x) => [x.id, x.count])).toEqual([
      ['any', 6], ['week', 2], ['month', 3], ['thisday', 3], ['2026', 3], ['2025', 2], ['2024', 1],
    ])
    expect(r.find((x) => x.id === 'week')).toMatchObject({ from: '2026-12-06', to: today })
    // This year runs only to today, so the date box never holds a day to come.
    expect(r.find((x) => x.id === '2026')).toMatchObject({ from: '2026-01-01', to: today })
    expect(r.find((x) => x.id === '2025')).toMatchObject({ from: '2025-01-01', to: '2025-12-31' })
  })

  it('finds the notes written on this date in every year', () => {
    const hit = searchEntries(list, { monthDay: '12-13' }).map((e) => e.body)
    expect(hit.sort()).toEqual(['a year back', 'today', 'two years back'])
  })
})
