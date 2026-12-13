import { describe, expect, it } from 'vitest'
import {
  ACCEPT, MAX_ATTACHMENT_BYTES, attachmentType, describeSize, fileNameFor, isPicture, kindOf, refuse, refusalText,
} from '../../src/lib/attachments'
import { safePhotos } from '../../src/lib/limits'

const ID = '0b9d6f4e-2f8a-4c1d-9a37-5e2b8c7d1f00'
const ID2 = '7c1e2d3f-4a5b-4c6d-8e7f-901a2b3c4d5e'

describe('attachmentType', () => {
  it('keeps a type it takes', () => {
    expect(attachmentType({ name: 'a.pdf', type: 'application/pdf' })).toBe('application/pdf')
    expect(attachmentType({ name: 'p.JPG', type: 'image/jpeg' })).toBe('image/jpeg')
  })
  it('goes by the extension when the system gave no type or a vague one', () => {
    expect(attachmentType({ name: 'Letter.docx', type: '' })).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(attachmentType({ name: 'old.DOC', type: 'application/octet-stream' })).toBe('application/msword')
    expect(attachmentType({ name: 'IMG_1.HEIC', type: '' })).toBe('image/heic')
  })
  it('reads a type with parameters', () => {
    expect(attachmentType({ name: 'n', type: 'text/plain; charset=utf-8' })).toBe('text/plain')
  })
  it('refuses what it does not take', () => {
    expect(attachmentType({ name: 'report.zip', type: 'application/zip' })).toBeNull()
    expect(attachmentType({ name: 'run.exe', type: '' })).toBeNull()
    expect(attachmentType({ name: 'page.html', type: 'text/html' })).toBeNull()
  })
})

describe('refuse', () => {
  it('passes a file in range', () => {
    expect(refuse({ name: 'a.pdf', type: 'application/pdf', size: 1000 })).toBeNull()
    expect(refuse({ name: 'a.pdf', type: 'application/pdf', size: MAX_ATTACHMENT_BYTES })).toBeNull()
  })
  it('says why a file is not attached', () => {
    const zip = refuse({ name: 'report.zip', type: 'application/zip', size: 10 })!
    expect(refusalText(zip)).toBe('Anchor can attach pictures, PDFs and documents; report.zip is none of these.')
    const big = refuse({ name: 'scan.pdf', type: 'application/pdf', size: MAX_ATTACHMENT_BYTES + 1 })!
    expect(refusalText(big)).toBe('scan.pdf is over 25 MB, the most one file can be.')
    expect(refuse({ name: 'e.txt', type: 'text/plain', size: 0 })?.reason).toBe('empty')
  })
})

describe('describing a file', () => {
  it('reads sizes as a person would', () => {
    expect(describeSize(512)).toBe('512 B')
    expect(describeSize(820 * 1024)).toBe('820 KB')
    expect(describeSize(3.4 * 1024 * 1024)).toBe('3.4 MB')
    expect(describeSize(24 * 1024 * 1024)).toBe('24 MB')
    expect(describeSize(undefined)).toBe('')
  })
  it('names a file the note kept no name for', () => {
    expect(fileNameFor({ name: 'Plan.pdf', type: 'application/pdf' })).toBe('Plan.pdf')
    expect(fileNameFor({ type: 'application/pdf' })).toBe('Attachment.pdf')
    expect(fileNameFor({ type: 'application/x-unknown' })).toBe('Attachment')
  })
  it('tells pictures from documents', () => {
    expect(isPicture({ type: 'image/png' })).toBe(true)
    expect(isPicture({ type: 'application/pdf' })).toBe(false)
    expect(kindOf({ type: 'application/pdf' })).toBe('PDF')
    expect(kindOf({ type: 'application/msword' })).toBe('Document')
  })
  it('offers the picker both types and extensions', () => {
    expect(ACCEPT).toContain('application/pdf')
    expect(ACCEPT).toContain('.docx')
  })
})

describe('safePhotos with names and sizes', () => {
  it('returns the same list when every reference is in range', () => {
    const list = [{ id: ID, type: 'application/pdf', name: 'a.pdf', size: 10 }, { id: ID2, type: 'image/jpeg' }]
    expect(safePhotos(list)).toBe(list)
  })
  it('cuts a long name and drops a size that is not one', () => {
    const list = [{ id: ID, type: 'application/pdf', name: 'x'.repeat(250) + '.pdf', size: Number.NaN }]
    const out = safePhotos(list)!
    expect(out).not.toBe(list)
    expect(out[0].name).toHaveLength(200)
    expect(out[0]).not.toHaveProperty('size')
  })
})
