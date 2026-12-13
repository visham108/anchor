import type { PhotoRef } from './types'

/**
 * What a note can carry: pictures, PDFs and documents.
 *
 * The account's store takes these types and no others (see the migration
 * journal_attachments), so a file is checked here, where the person attaching
 * it can be told, and not refused later in a queue.
 */
export const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'] as const
export const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/rtf',
  'text/plain',
] as const

const ALLOWED = new Set<string>([...PICTURE_TYPES, ...DOCUMENT_TYPES])

/** By extension, for systems that give a file no type, or a vaguer one. */
const BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  txt: 'text/plain', md: 'text/plain',
}

/** The same limit as the account's store: 25 MB a file. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

/** What the file picker offers: the types, and the extensions for systems that go by those. */
export const ACCEPT = [...ALLOWED, ...Object.keys(BY_EXTENSION).map((x) => '.' + x)].join(',')

function extension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** The type a file is kept under, or null when Anchor does not take it. */
export function attachmentType(file: { name: string; type: string }): string | null {
  const given = file.type.toLowerCase().split(';')[0].trim()
  if (ALLOWED.has(given)) return given
  const guessed = BY_EXTENSION[extension(file.name)]
  return guessed ?? null
}

export type Refusal = { name: string; reason: 'type' | 'size' | 'empty' }

/** Why a file cannot be attached, or null when it can. */
export function refuse(file: { name: string; type: string; size: number }): Refusal | null {
  if (!attachmentType(file)) return { name: file.name, reason: 'type' }
  if (file.size === 0) return { name: file.name, reason: 'empty' }
  if (file.size > MAX_ATTACHMENT_BYTES) return { name: file.name, reason: 'size' }
  return null
}

/** What a person is told when a file is not attached. */
export function refusalText(r: Refusal): string {
  if (r.reason === 'type') return `Anchor can attach pictures, PDFs and documents; ${r.name} is none of these.`
  if (r.reason === 'empty') return `${r.name} is empty.`
  return `${r.name} is over 25 MB, the most one file can be.`
}

export function isPicture(ref: Pick<PhotoRef, 'type'>): boolean {
  return ref.type.startsWith('image/')
}

/** A size as a person reads it: 820 KB, 3.4 MB. */
export function describeSize(bytes: number | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/** A name to save a file under when the note kept none: "Attachment.pdf". */
export function fileNameFor(ref: Pick<PhotoRef, 'name' | 'type'>): string {
  if (ref.name) return ref.name
  const ext = Object.entries(BY_EXTENSION).find(([, t]) => t === ref.type)?.[0]
  return ext ? `Attachment.${ext}` : 'Attachment'
}

/** What kind of file it is, in a word, for a label: "PDF", "Document", "Picture". */
export function kindOf(ref: Pick<PhotoRef, 'type'>): string {
  if (isPicture(ref)) return 'Picture'
  if (ref.type === 'application/pdf') return 'PDF'
  if (ref.type === 'text/plain') return 'Text'
  return 'Document'
}
