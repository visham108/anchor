import { expect, test, type Page } from '@playwright/test'

async function write(page: Page, body: string) {
  await page.getByLabel('Write a new note').fill(body)
  await page.getByRole('button', { name: 'Save note' }).click()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/#/journal')
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
})

test('a note is written, filed by tag, and found by text', async ({ page }) => {
  await write(page, 'Sixteen rounds before the sun. #japa')
  await write(page, 'Read a chapter of the Nectar of Devotion. #reading')

  await expect(page.locator('.jcard')).toHaveCount(2)

  await page.getByLabel('Search the journal').fill('nectar')
  await expect(page.locator('.jcard')).toHaveCount(1)
  await expect(page.locator('.jcard')).toContainText('Nectar of Devotion')
  // The match itself is marked.
  await expect(page.locator('.jbody mark')).toHaveText('Nectar')

  await page.getByLabel('Search the journal').fill('')
  await page.locator('.tagbar').getByRole('button', { name: /^#japa/ }).click()
  await expect(page.locator('.jcard')).toHaveCount(1)
  await expect(page.locator('.jcard')).toContainText('Sixteen rounds')
})

test('extra words narrow the search rather than widening it', async ({ page }) => {
  await write(page, 'A long reading morning.')
  await write(page, 'A long japa morning.')

  const search = page.getByLabel('Search the journal')
  await search.fill('morning')
  await expect(page.locator('.jcard')).toHaveCount(2)
  await search.fill('morning japa')
  await expect(page.locator('.jcard')).toHaveCount(1)
})

test('an entry can be rewritten, and its tags follow', async ({ page }) => {
  await write(page, 'First thought. #draft')
  const onEntry = page.locator('.jtags')
  await expect(onEntry.getByRole('button', { name: '#draft' })).toBeVisible()

  await page.getByRole('button', { name: /^Edit the note written at/ }).click()
  await page.getByLabel('Edit this note').fill('Second thought, better put. #settled')
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  await expect(page.locator('.jbody')).toContainText('Second thought, better put.')
  await expect(onEntry.getByRole('button', { name: '#settled' })).toBeVisible()
  await expect(onEntry.getByRole('button', { name: '#draft' })).toHaveCount(0)
  await expect(page.locator('.jcard .meta')).toContainText('edited')
})

test('Escape leaves an edit without changing anything', async ({ page }) => {
  await write(page, 'Leave me as I am.')
  await page.getByRole('button', { name: /^Edit the note written at/ }).click()
  await page.getByLabel('Edit this note').fill('Changed.')
  await page.getByLabel('Edit this note').press('Escape')
  await expect(page.locator('.jbody')).toContainText('Leave me as I am.')
})

test('a note can be pinned, and deleting one can be undone', async ({ page }) => {
  await write(page, 'Worth keeping.')

  await page.getByRole('button', { name: /^Pin the note/ }).click()
  await expect(page.locator('.jcard.pin')).toHaveCount(1)

  await page.getByRole('button', { name: /^Delete the note/ }).click()
  await expect(page.locator('.jcard')).toHaveCount(0)

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.jcard')).toHaveCount(1)
  await expect(page.locator('.jcard')).toContainText('Worth keeping.')
})

test('half a year of writing is in Insights, once there is something to show', async ({ page }) => {
  await write(page, 'The first line.')
  await expect(page.getByRole('heading', { name: 'Half a year of writing' })).toHaveCount(0)
  await page.goto('/#/insights?lens=journal&over=7')
  const card = page.locator('.card2', { has: page.getByRole('heading', { name: 'Half a year of writing' }) })
  await expect(card).toContainText(/^Half a year of writing1 of \d+ days/)
  await expect(card.locator('.heat i[data-n]')).toHaveCount(1)
})

test('the command palette goes to a date typed in words', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('combobox', { name: 'Type a command, or a date' })
  await expect(box).toBeFocused()

  await box.fill('4 dec 2026')
  await expect(page.getByRole('option', { name: /Go to Friday, 4 December/ })).toBeVisible()
  await box.press('Enter')

  await expect(page).toHaveURL(/#\/day\/2026-12-04$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{1,2} [A-Z][a-z]+/)
})

test('the command palette opens a new note and closes on Escape', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('combobox', { name: 'Type a command, or a date' })
  await box.fill('new')
  await box.press('Enter')
  await expect(page.getByLabel('Write a new note')).toBeFocused()

  await page.keyboard.press('ControlOrMeta+k')
  await expect(box).toBeVisible()
  await box.press('Escape')
  await expect(box).toHaveCount(0)
})

test('the command palette changes the theme', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('combobox', { name: 'Type a command, or a date' })
  await box.fill('theme: dark')
  await box.press('Enter')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('a tag can be picked, typed in its own field, and taken off without editing the words', async ({ page }) => {
  await write(page, 'Sixteen rounds before the sun. #japa')
  const box = page.getByLabel('Write a new note')
  const tags = page.locator('.journalTop').getByRole('group', { name: 'Tags for this note' })

  // A tag used before is offered, and picking it writes it in.
  await box.fill('A long class on the Bhāgavatam.')
  await tags.getByRole('button', { name: '#japa' }).click()
  await expect(box).toHaveValue('A long class on the Bhāgavatam.\n#japa ')
  await expect(tags.getByRole('button', { name: '#japa' })).toHaveAttribute('aria-pressed', 'true')

  // A new one is typed without the #, and joins the line of tags.
  await tags.getByLabel('New tag').fill('Hearing')
  await tags.getByLabel('New tag').press('Enter')
  await expect(box).toHaveValue('A long class on the Bhāgavatam.\n#japa #hearing ')
  await expect(tags.getByLabel('New tag')).toHaveValue('')

  // Unpicking takes it off again.
  await tags.getByRole('button', { name: '#japa' }).click()
  await expect(box).toHaveValue('A long class on the Bhāgavatam.\n#hearing')

  await page.getByRole('button', { name: 'Save note' }).click()
  await page.locator('.tagbar').getByRole('button', { name: /^#hearing/ }).click()
  await expect(page.locator('.jcard')).toHaveCount(1)
  await expect(page.locator('.jcard')).toContainText('Bhāgavatam')
})

test('every tag is under the search, by name, folded until asked', async ({ page }) => {
  // Two notes, 30 tags between them: t01 to t30, written out of order.
  const names = Array.from({ length: 30 }, (_, i) => `t${String(i + 1).padStart(2, '0')}`)
  await write(page, `First. ${names.slice(15).reverse().map((t) => `#${t}`).join(' ')}`)
  await write(page, `Second. ${names.slice(0, 15).map((t) => `#${t}`).join(' ')} #t30`)

  const bar = page.locator('.tagbar')
  const chips = bar.locator('button.tag')
  await expect(page.locator('.tagsHead')).toHaveText('30 tags')
  // Folded: the first 20 by name.
  await expect(chips).toHaveCount(20)
  await expect(chips.first()).toHaveText(/^#t01/)
  await expect(chips.nth(19)).toHaveText(/^#t20/)

  const more = bar.getByRole('button', { name: 'Show all 30 tags' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(chips).toHaveCount(30)
  await expect(chips.last()).toHaveText(/^#t30\s*2$/)

  // A tag picked from beyond the fold stays in sight once folded again.
  await bar.getByRole('button', { name: /^#t30/ }).click()
  await expect(page.locator('.jcard')).toHaveCount(2)
  await bar.getByRole('button', { name: 'Show fewer' }).click()
  await expect(chips).toHaveCount(21)
  await expect(bar.getByRole('button', { name: /^#t30/ })).toHaveAttribute('aria-pressed', 'true')
  await bar.getByRole('button', { name: /^#t30/ }).click()

  // Typing narrows the tags with the notes, and the fold gives way.
  await page.getByLabel('Search the journal').fill('t2')
  await expect(chips).toHaveCount(10)
  await expect(page.locator('.tagsHead')).toHaveText('30 tags, 10 matching')
  await expect(bar.getByRole('button', { name: /^Show all/ })).toHaveCount(0)
})

/** Fifty made-up notes, one a day back from 9 December, but two on 20 November, the twentieth day. */
async function fifty(page: Page) {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((done) => {
      const r = indexedDB.open('anchor')
      r.onsuccess = () => done(r.result)
    })
    const tx = db.transaction('journal', 'readwrite')
    for (let i = 0; i < 50; i++) {
      const date = new Date(Date.UTC(2026, 11, 9) - (i < 20 ? i : i - 1) * 864e5).toISOString().slice(0, 10)
      const at = `${date}T0${i === 20 ? 8 : 9}:00:00.000Z`
      tx.objectStore('journal').put({ id: `n${i}`, at, date, title: '', body: `Made-up note ${i}. #${i % 2 ? 'odd' : 'even'}`, tags: [i % 2 ? 'odd' : 'even'], mood: null, pinned: false, createdAt: at, updatedAt: at }, `n${i}`)
    }
    await new Promise((done) => { tx.oncomplete = done })
    db.close()
  })
}

test('the journal opens with its latest notes, and the earlier ones come when asked for', async ({ page }) => {
  await fifty(page)
  await page.goto('about:blank')
  await page.goto('/#/journal')
  const cards = page.locator('.jcard')
  // Whole days: the twentieth note's day has another, so both are shown.
  await expect(cards).toHaveCount(21)
  await expect(page.locator('.moreNotes p')).toHaveText('21 of 50 shown')

  const more = page.getByRole('button', { name: 'Show earlier notes' })
  await more.click()
  await expect(cards).toHaveCount(41)
  // The keyboard goes on from the first day that was added.
  await expect(page.locator('.jday h2').nth(20)).toBeFocused()
  await more.click()
  await expect(cards).toHaveCount(50)
  await expect(more).toHaveCount(0)

  // A search looks through every note, shown or not, and starts a list of its own.
  await page.locator('#tagbar').getByRole('button', { name: '#odd' }).click()
  await expect(cards).toHaveCount(20)
  await expect(page.locator('.moreNotes p')).toHaveText('20 of 25 shown')
  await page.getByRole('searchbox').fill('note 49')
  await expect(cards).toHaveCount(1)
  await expect(more).toHaveCount(0)
})

test('oldest first offers the later notes, and a link to an old note still finds it', async ({ page }) => {
  await fifty(page)
  await page.goto('about:blank')
  await page.goto('/#/journal/n45')
  await expect(page.locator('#entry-n45')).toBeInViewport()
  await page.goto('about:blank')
  await page.goto('/#/journal')
  await page.getByRole('button', { name: 'Oldest first' }).click()
  await expect(page.locator('.jcard').first()).toContainText('Made-up note 49.')
  await expect(page.locator('.jcard')).toHaveCount(20)
  await page.getByRole('button', { name: 'Show later notes' }).click()
  await expect(page.locator('.jcard')).toHaveCount(40)
})
