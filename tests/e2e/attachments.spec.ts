import { expect, test, type Page } from '@playwright/test'

// Made-up files, made here: a one-pixel picture, a tiny PDF, a document.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n')
const DOCX = Buffer.from('PK\u0003\u0004 a made-up document')

const picture = { name: 'garden.png', mimeType: 'image/png', buffer: PNG }
const pdf = { name: 'Reading plan.pdf', mimeType: 'application/pdf', buffer: PDF }
// Some systems give a Word file no type at all; Anchor goes by its name.
const docx = { name: 'Letter.docx', mimeType: '', buffer: DOCX }

function composer(page: Page) {
  return page.locator('.compose').first()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/#/journal')
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible()
})

test('pictures, a PDF and a document are attached to a new note and kept', async ({ page }) => {
  await page.getByLabel('Write a new note').fill('The plan for the week. #reading')
  await composer(page).getByLabel('Files to attach').setInputFiles([picture, pdf, docx])

  // Before saving: the picture as a preview, the others as chips, each removable.
  const pending = composer(page).getByRole('list', { name: 'Attached to this note' })
  await expect(pending.getByRole('img', { name: 'garden.png' })).toBeVisible()
  await expect(pending).toContainText('Reading plan.pdf')
  await expect(pending).toContainText('Letter.docx')
  await expect(pending.getByRole('button', { name: /^Remove / })).toHaveCount(3)

  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(pending).toHaveCount(0)

  const card = page.locator('.jcard')
  await expect(card).toHaveCount(1)
  await expect(card.locator('.jphotos .ph')).toHaveCount(1)
  await expect(card.locator('.jphotos img')).toBeVisible()
  const files = card.getByRole('list', { name: /^Files on/ })
  await expect(files.getByRole('button')).toHaveCount(2)
  await expect(files).toContainText('Reading plan.pdf')
  await expect(files).toContainText('Letter.docx')

  // Kept on the device: there after a reload.
  await page.waitForTimeout(900) // the store writes a moment after the change
  await page.reload()
  await expect(page.locator('.jcard').getByRole('list', { name: /^Files on/ }).getByRole('button')).toHaveCount(2)
  await expect(page.locator('.jcard .jphotos img')).toBeVisible()
})

test('tapping a file saves it under its own name', async ({ page }) => {
  await composer(page).getByLabel('Files to attach').setInputFiles([pdf])
  await page.getByRole('button', { name: 'Save note' }).click()

  const chip = page.locator('.jcard').getByRole('button', { name: /^Save Reading plan\.pdf \d+ B \(PDF\) from the note of / })
  const [download] = await Promise.all([page.waitForEvent('download'), chip.click()])
  expect(download.suggestedFilename()).toBe('Reading plan.pdf')
})

test('a note can be only a file, and the search finds it by the file name', async ({ page }) => {
  const save = page.getByRole('button', { name: 'Save note' })
  await expect(save).toBeDisabled()
  await composer(page).getByLabel('Files to attach').setInputFiles([docx])
  await expect(save).toBeEnabled()
  await save.click()
  await expect(page.locator('.jcard')).toHaveCount(1)

  await page.getByLabel('Search the journal').fill('letter')
  await expect(page.locator('.jcard')).toHaveCount(1)
  await page.getByLabel('Search the journal').fill('invoice')
  await expect(page.locator('.jcard')).toHaveCount(0)
})

test('a file taken off before saving is not attached', async ({ page }) => {
  await page.getByLabel('Write a new note').fill('Two files, one kept.')
  await composer(page).getByLabel('Files to attach').setInputFiles([pdf, docx])
  await composer(page).getByRole('button', { name: 'Remove Letter.docx' }).click()
  await page.getByRole('button', { name: 'Save note' }).click()
  const files = page.locator('.jcard').getByRole('list', { name: /^Files on/ })
  await expect(files.getByRole('button')).toHaveCount(1)
  await expect(files).toContainText('Reading plan.pdf')
})

test('editing a note adds a file and takes one off', async ({ page }) => {
  await page.getByLabel('Write a new note').fill('A note to change.')
  await composer(page).getByLabel('Files to attach').setInputFiles([pdf])
  await page.getByRole('button', { name: 'Save note' }).click()

  await page.getByRole('button', { name: /^Edit the note written at/ }).click()
  const editor = page.locator('.jcard .compose')
  await expect(editor.getByRole('list', { name: 'Attached to this note' })).toContainText('Reading plan.pdf')
  await editor.getByRole('button', { name: 'Remove Reading plan.pdf' }).click()
  await editor.getByLabel('Files to attach').setInputFiles([docx])
  await editor.getByRole('button', { name: 'Save', exact: true }).click()

  const files = page.locator('.jcard').getByRole('list', { name: /^Files on/ })
  await expect(files.getByRole('button')).toHaveCount(1)
  await expect(files).toContainText('Letter.docx')
  await expect(page.locator('.jcard')).toContainText('A note to change.')

  await page.waitForTimeout(900) // the store writes a moment after the change
  await page.reload()
  await expect(page.locator('.jcard').getByRole('list', { name: /^Files on/ })).toContainText('Letter.docx')
  await expect(page.locator('.jcard')).not.toContainText('Reading plan.pdf')
})

test('a file Anchor does not take, or one too large, is refused with the reason', async ({ page }) => {
  await composer(page).getByLabel('Files to attach').setInputFiles([
    { name: 'report.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') },
  ])
  await expect(page.getByText('Anchor can attach pictures, PDFs and documents; report.zip is none of these.')).toBeVisible()
  await expect(composer(page).getByRole('list', { name: 'Attached to this note' })).toHaveCount(0)

  await composer(page).getByLabel('Files to attach').setInputFiles([
    { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(25 * 1024 * 1024 + 1) },
  ])
  await expect(page.getByText('scan.pdf is over 25 MB, the most one file can be.')).toBeVisible()
  await expect(composer(page).getByRole('list', { name: 'Attached to this note' })).toHaveCount(0)
})
