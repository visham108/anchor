import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { File as FileIcon, FileText, Paperclip, X } from 'lucide-react'
import { useStore } from '../state/store'
import { useToast } from '../state/toasts'
import { ACCEPT, attachmentType, describeSize, kindOf, refuse, refusalText } from '../lib/attachments'
import { LIMITS } from '../lib/limits'
import { holdUnsavedFiles } from '../lib/updates'
import type { PhotoBlob } from '../lib/backends/types'
import type { PhotoRef } from '../lib/types'

/** Pictures a browser can draw for a preview. HEIC and HEIF show as a file until saved. */
const PREVIEWABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

export interface PendingFile {
  ref: PhotoRef
  blob: Blob
  /** A preview, for pictures the browser can draw. */
  url?: string
}

export interface Attachments {
  items: PendingFile[]
  add: (files: FileList | File[]) => void
  remove: (id: string) => void
  /** Keeps the files on this device and hands back their references, or null if they could not be kept. */
  keep: () => Promise<PhotoRef[] | null>
  clear: () => void
}

/**
 * Files chosen for a note and not yet saved with it. `already` is how many
 * the note holds now, so the fifty-a-note limit counts both.
 */
export function useAttachments(already = 0): Attachments {
  const { backend } = useStore()
  const toast = useToast()
  const [items, setItems] = useState<PendingFile[]>([])
  const live = useRef(items)
  live.current = items

  // Previews are let go of when the note is saved, discarded or closed.
  useEffect(() => () => live.current.forEach((p) => p.url && URL.revokeObjectURL(p.url)), [])

  // Words being written outlive a reload; files do not, so a refresh asks first.
  const holds = items.length > 0
  useEffect(() => {
    holdUnsavedFiles(live, holds)
    return () => holdUnsavedFiles(live, false)
  }, [holds])

  const add = useCallback(
    (list: FileList | File[]) => {
      const files = Array.from(list)
      if (!files.length) return
      const room = LIMITS.photos - already - live.current.length
      const taken: PendingFile[] = []
      const said: string[] = []
      for (const f of files) {
        const no = refuse(f)
        if (no) {
          said.push(refusalText(no))
          continue
        }
        if (taken.length >= room) {
          said.push(`A note can hold ${LIMITS.photos} attachments.`)
          break
        }
        const type = attachmentType(f)!
        taken.push({
          ref: { id: crypto.randomUUID(), type, name: f.name.slice(0, LIMITS.fileName), size: f.size },
          blob: f,
          url: PREVIEWABLE.has(type) ? URL.createObjectURL(f) : undefined,
        })
      }
      if (said.length) toast.show(said.length === 1 ? said[0] : `${said.length} files were not attached. ${said[0]}`)
      if (taken.length) setItems((prev) => [...prev, ...taken])
    },
    [already, toast],
  )

  const remove = useCallback((id: string) => {
    setItems((prev) => {
      const gone = prev.find((p) => p.ref.id === id)
      if (gone?.url) URL.revokeObjectURL(gone.url)
      return prev.filter((p) => p.ref.id !== id)
    })
  }, [])

  const clear = useCallback(() => {
    live.current.forEach((p) => p.url && URL.revokeObjectURL(p.url))
    setItems([])
  }, [])

  const keep = useCallback(async () => {
    const now = live.current
    if (!now.length) return []
    const blobs: PhotoBlob[] = now.map((p) => ({ id: p.ref.id, blob: p.blob }))
    try {
      // On the device before the note that refers to them is saved, so the
      // save that sends them to the account finds them here.
      await backend.savePhotos(blobs)
      return now.map((p) => p.ref)
    } catch (e) {
      toast.show(`The files could not be kept on this device: ${(e as Error).message}`)
      return null
    }
  }, [backend, toast])

  return { items, add, remove, keep, clear }
}

/** A paperclip that opens the file picker. */
export function AttachButton({ attachments }: { attachments: Attachments }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        className="quiet attach"
        title="Attach pictures, PDFs or documents, up to 25 MB each"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => input.current?.click()}
      >
        <Paperclip size={16} aria-hidden="true" />
        Attach
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        aria-label="Files to attach"
        onChange={(e) => {
          if (e.target.files) attachments.add(e.target.files)
          e.target.value = ''
        }}
      />
    </>
  )
}

/** Dropping files on the writing area attaches them; pasting a picture does too. */
export function useDropFiles(attachments: Attachments) {
  const [over, setOver] = useState(false)
  const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e: DragEvent) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setOver(false)
        attachments.add(e.dataTransfer.files)
      },
    },
    onPaste: (e: ClipboardEvent) => {
      if (!e.clipboardData.files.length) return
      e.preventDefault()
      attachments.add(e.clipboardData.files)
    },
  }
}

function FileGlyph({ type }: { type: string }) {
  return type === 'application/pdf' || type.startsWith('text/') || type.includes('word') || type.includes('opendocument')
    ? <FileText size={16} aria-hidden="true" />
    : <FileIcon size={16} aria-hidden="true" />
}

/** A file's name and size, as a chip's text. */
export function ChipText({ file }: { file: PhotoRef }) {
  return (
    <>
      <FileGlyph type={file.type} />
      <span className="fname">{file.name || kindOf(file)}</span>
      {file.size != null && <>{' '}<span className="fsize">{describeSize(file.size)}</span></>}
    </>
  )
}

/**
 * What a note will carry when saved: chosen files, and in the editor the
 * ones it already holds. Each can be taken off before saving.
 */
export function AttachmentList({ pending, held = [], onDropHeld, onDropPending }: {
  pending: PendingFile[]
  held?: PhotoRef[]
  onDropHeld?: (id: string) => void
  onDropPending: (id: string) => void
}) {
  if (!pending.length && !held.length) return null
  const label = (r: PhotoRef) => r.name || kindOf(r)
  return (
    <ul className="pending" aria-label="Attached to this note">
      {held.map((r) => (
        <li key={r.id} className="fchip">
          <ChipText file={r} />
          <button type="button" className="icon" aria-label={`Remove ${label(r)}`} onClick={() => onDropHeld?.(r.id)}>
            <X size={14} />
          </button>
        </li>
      ))}
      {pending.map((p) => (
        <li key={p.ref.id} className={p.url ? 'pthumb' : 'fchip'}>
          {p.url ? <img src={p.url} alt={label(p.ref)} /> : <ChipText file={p.ref} />}
          <button type="button" className="icon" aria-label={`Remove ${label(p.ref)}`} onClick={() => onDropPending(p.ref.id)}>
            <X size={14} />
          </button>
        </li>
      ))}
    </ul>
  )
}
