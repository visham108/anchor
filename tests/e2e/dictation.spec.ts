import { expect, test, type Page } from '@playwright/test'
import { unfold } from './fold'

/**
 * Dictation goes through the browser's own speech recogniser, which a test
 * cannot speak to. This stand-in takes its place before the app loads and lets
 * each test say what was "heard", the way Chrome reports it: a list of results
 * for the current run, each final or still settling, from a given index.
 */
const FAKE_RECOGNISER = `
  window.__speech = { starts: 0, stops: 0, aborts: 0, last: null }
  class FakeRecognition {
    constructor() {
      this.lang = ''
      this.continuous = false
      this.interimResults = false
      this.maxAlternatives = 1
      this.onresult = null
      this.onerror = null
      this.onend = null
      this.running = false
      window.__speech.last = this
    }
    start() {
      if (this.running) throw new DOMException('already started', 'InvalidStateError')
      if (window.__speech.refuseRestart && window.__speech.starts > 0) {
        throw new DOMException('not allowed without a tap', 'NotAllowedError')
      }
      this.running = true
      window.__speech.starts += 1
    }
    stop() {
      if (!this.running) return
      this.running = false
      window.__speech.stops += 1
      setTimeout(() => this.onend && this.onend(), 20)
    }
    abort() {
      if (!this.running) return
      this.running = false
      window.__speech.aborts += 1
      setTimeout(() => {
        this.onerror && this.onerror({ error: 'aborted' })
        this.onend && this.onend()
      }, 20)
    }
  }
  window.SpeechRecognition = FakeRecognition
  window.webkitSpeechRecognition = FakeRecognition
`

interface Speech {
  starts: number
  stops: number
  aborts: number
  last: {
    lang: string
    continuous: boolean
    interimResults: boolean
    running: boolean
    onresult: ((e: unknown) => void) | null
    onerror: ((e: unknown) => void) | null
    onend: (() => void) | null
  }
}

/** Results for the current run: [words, final?], reported from index `from`. */
async function hear(page: Page, results: Array<[string, boolean]>, from = 0) {
  await page.evaluate(
    ({ results, from }) => {
      const speech = (window as unknown as { __speech: Speech }).__speech
      const list = results.map(([transcript, isFinal]) =>
        Object.assign([{ transcript, confidence: 0.9 }], { isFinal }),
      )
      speech.last.onresult?.({ resultIndex: from, results: list })
    },
    { results, from },
  )
}

/** The browser ends the current run, as it does after a pause. */
async function endRun(page: Page) {
  await page.evaluate(() => {
    const r = (window as unknown as { __speech: Speech }).__speech.last
    r.running = false
    r.onend?.()
  })
}

async function fail(page: Page, error: string) {
  await page.evaluate((error) => {
    const r = (window as unknown as { __speech: Speech }).__speech.last
    r.running = false
    r.onerror?.({ error })
    r.onend?.()
  }, error)
}

/** Whether the page runs as Chrome on Android, whose results repeat and run on. */
async function onAndroid(page: Page): Promise<boolean> {
  return page.evaluate(() => /Android/i.test(navigator.userAgent))
}

async function speech(page: Page) {
  return page.evaluate(() => {
    const s = (window as unknown as { __speech: Speech }).__speech
    return { starts: s.starts, stops: s.stops, aborts: s.aborts, running: s.last?.running ?? false }
  })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: FAKE_RECOGNISER })
})

test.describe('in the journal', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#/journal')
    await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
  })

  test('a note is spoken, punctuated, tagged and saved', async ({ page }) => {
    const box = page.getByLabel('Write a new note')
    const hint = page.locator('.journalTop .compose .foot')

    await page.getByRole('button', { name: 'Speak' }).click()
    await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible()
    await expect(hint).toContainText('A pause ends a sentence; say “comma” or “new paragraph” as you go.')
    await expect(page.getByRole('status').filter({ hasText: 'Listening' })).toHaveCount(1)

    // Words still settling are shown, not written.
    await hear(page, [['today I chanted', false]])
    await expect(page.locator('.hint.heard')).toHaveText('today I chanted')
    await expect(box).toHaveValue('')

    await hear(page, [['today I chanted sixteen rounds full stop', true]])
    await expect(box).toHaveValue('Today I chanted sixteen rounds.')
    await hear(page, [['today I chanted sixteen rounds full stop', true], [' hashtag japa', true]], 1)
    await expect(box).toHaveValue('Today I chanted sixteen rounds. #japa')
    await expect(page.locator('.hint.heard')).toHaveCount(0)

    const asked = await page.evaluate(() => {
      const r = (window as unknown as { __speech: Speech }).__speech.last
      return { lang: r.lang, continuous: r.continuous, interim: r.interimResults }
    })
    expect(asked).toEqual({ lang: 'en-IN', continuous: true, interim: true })

    await page.getByRole('button', { name: 'Stop listening' }).click()
    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
    expect((await speech(page)).stops).toBe(1)

    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.locator('.jcard')).toHaveCount(1)
    await expect(page.locator('.jcard .jbody')).toHaveText('Today I chanted sixteen rounds. #japa')
    await expect(page.locator('.jtags').getByRole('button', { name: '#japa' })).toBeVisible()
  })

  test('saving while listening keeps the words still being heard', async ({ page }) => {
    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['a quiet mind after mangala arati', false]])
    await expect(page.locator('.hint.heard')).toHaveText('a quiet mind after mangala arati')

    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.locator('.jcard .jbody')).toHaveText('A quiet mind after mangala arati.')
    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
    await expect(page.getByLabel('Write a new note')).toHaveValue('')
    expect(await speech(page)).toMatchObject({ aborts: 1, running: false })
  })

  test('words go in where the caret is, and the caret follows them', async ({ page }) => {
    const box = page.getByLabel('Write a new note')
    await box.fill('Morning. Evening.')
    for (let i = 0; i < 9; i++) await box.press('ArrowLeft')

    await page.getByRole('button', { name: 'Speak' }).click()
    await expect(box).toBeFocused()
    await hear(page, [['a walk full stop', true]])
    await expect(box).toHaveValue('Morning. A walk. Evening.')
    expect(await box.evaluate((el: HTMLTextAreaElement) => el.selectionEnd)).toBe(16)
  })

  test('a caret moved without keys, as a phone tap does, is where the words go', async ({ page }) => {
    const box = page.getByLabel('Write a new note')
    await box.fill('Morning. Evening.')
    await box.click()
    // A phone settles the caret after the tap's pointer events have gone by.
    await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(9, 9))

    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['a walk full stop', true]])
    await expect(box).toHaveValue('Morning. A walk. Evening.')
  })

  test('listening carries on through pauses, and stops after a long silence', async ({ page }) => {
    const box = page.getByLabel('Write a new note')
    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['first thought', true]])
    await endRun(page)

    // The browser ended its run after a pause; Anchor starts it again.
    expect((await speech(page)).starts).toBe(2)
    await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible()
    await hear(page, [['second thought', true]])
    // A pause ends each sentence; on Android, the end of the run does.
    await endRun(page)
    await expect(box).toHaveValue('First thought. Second thought.')

    // Three runs in a row that hear nothing, and it stops without complaint.
    for (let i = 0; i < 3; i++) await endRun(page)
    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
    await expect(page.locator('.hint.problem')).toHaveCount(0)
    expect((await speech(page)).starts).toBe(5)
  })

  test('says so when nothing at all was heard', async ({ page }) => {
    await page.getByRole('button', { name: 'Speak' }).click()
    for (let i = 0; i < 3; i++) await endRun(page)
    await expect(page.locator('.hint.problem')).toHaveText('Nothing was heard. Try again, a little closer to the microphone.')
    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
  })

  test('a browser that will not listen again on its own stops quietly, keeping the words', async ({ page }) => {
    await page.evaluate(() => {
      (window as unknown as { __speech: { refuseRestart: boolean } }).__speech.refuseRestart = true
    })
    const box = page.getByLabel('Write a new note')
    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['one thought', true]])
    await hear(page, [['one thought', true], [' and another', false]], 1)
    await endRun(page)

    // Android's results run on across pauses, so only the run's end closes it.
    await expect(box).toHaveValue(await onAndroid(page) ? 'One thought and another.' : 'One thought. And another.')
    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
    await expect(page.locator('.hint.problem')).toHaveCount(0)
  })

  test('a refusal on a run Anchor started again is not called a blocked microphone', async ({ page }) => {
    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['first part', true]])
    await endRun(page)
    expect((await speech(page)).starts).toBe(2)
    await fail(page, 'not-allowed')

    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
    await expect(page.locator('.hint.problem')).toHaveCount(0)
    await expect(page.getByLabel('Write a new note')).toHaveValue('First part.')
  })

  test('once a spoken note is saved, typing is left where it is', async ({ page }) => {
    const box = page.getByLabel('Write a new note')
    await box.focus()
    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['a short line', true], [' still coming', false]])
    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.locator('.jcard .jbody')).toHaveText(
      await onAndroid(page) ? 'A short line still coming.' : 'A short line. Still coming.',
    )

    await box.fill('Typed afterwards, well past where the last words ended')
    await box.press('X')
    await expect(box).toHaveValue('Typed afterwards, well past where the last words endedX')
  })

  test('a blocked microphone is explained, and typing clears the message', async ({ page }) => {
    await page.getByRole('button', { name: 'Speak' }).click()
    await fail(page, 'not-allowed')

    const blocked = 'The microphone is blocked for Anchor. Allow it in the browser’s site settings, then try again.'
    await expect(page.locator('.hint.problem')).toHaveText(blocked)
    await expect(page.getByRole('status').filter({ hasText: blocked })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
    // It does not try again on its own.
    expect((await speech(page)).starts).toBe(1)

    await page.getByLabel('Write a new note').fill('Typed instead.')
    await expect(page.locator('.hint.problem')).toHaveCount(0)
    await expect(page.locator('.journalTop .compose .foot')).toContainText('A #tag files it.')
  })

  test('an entry being rewritten takes dictation, and Escape drops it', async ({ page }) => {
    await page.getByLabel('Write a new note').fill('Morning japa.')
    await page.getByRole('button', { name: 'Save note' }).click()

    await page.getByRole('button', { name: /^Edit the note written at/ }).click()
    const editor = page.getByLabel('Edit this note')
    const card = page.locator('.jcard')
    await card.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['then reading full stop', true]])
    await expect(editor).toHaveValue('Morning japa. Then reading.')
    await card.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.jcard .jbody')).toHaveText('Morning japa. Then reading.')

    await page.getByRole('button', { name: /^Edit the note written at/ }).click()
    await card.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['and this should go', true]])
    await page.getByLabel('Edit this note').press('Escape')
    await expect(page.locator('.jcard .jbody')).toHaveText('Morning japa. Then reading.')
    expect(await speech(page)).toMatchObject({ running: false })
  })

  test('Chrome on Android repeating itself is written once', async ({ page }) => {
    const android = await page.evaluate(() => /Android/i.test(navigator.userAgent))
    test.skip(!android, 'Only Chrome on Android repeats earlier words in later results.')

    const box = page.getByLabel('Write a new note')
    await page.getByRole('button', { name: 'Speak' }).click()
    await hear(page, [['hare krishna', true]])
    await hear(page, [['hare krishna hare rama', true]])
    await hear(page, [['hare krishna hare rama', true]])
    await expect(box).toHaveValue('Hare krishna hare rama')
    // Its results do not mark the pauses, so the sentence ends with the run.
    await page.getByRole('button', { name: 'Stop listening' }).click()
    await expect(box).toHaveValue('Hare krishna hare rama.')
  })
})

test('a note for the day can be spoken, and Ctrl or ⌘ with Enter saves it', async ({ page }) => {
  await page.goto('/#/today')
  await unfold(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const box = page.getByLabel('Today’s note')
  const band = page.locator('section.notes')

  await band.getByRole('button', { name: 'Speak' }).click()
  await hear(page, [['kirtan in the evening full stop', true]])
  await expect(box).toHaveValue('Kirtan in the evening.')
  await box.press('ControlOrMeta+Enter')

  await expect(band.locator('.dayNotes .jcard')).toContainText('Kirtan in the evening.')
  await expect(box).toHaveValue('')
  await expect(band.getByRole('button', { name: 'Speak' })).toBeVisible()
})

test.describe('where the browser cannot listen', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>
      delete w.SpeechRecognition
      delete w.webkitSpeechRecognition
    })
  })

  test('there is no microphone to press, and notes are written as before', async ({ page }) => {
    await page.goto('/#/journal')
    await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Speak' })).toHaveCount(0)
    await page.getByLabel('Write a new note').fill('Typed, as ever.')
    await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.locator('.jcard .jbody')).toHaveText('Typed, as ever.')
  })
})
