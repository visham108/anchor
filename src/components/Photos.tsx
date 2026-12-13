import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImageOff, X } from 'lucide-react'
import { useStore } from '../state/store'
import { ChipText } from './Attach'
import { fileNameFor, isPicture, kindOf } from '../lib/attachments'
import type { Backend } from '../lib/backends/types'
import type { PhotoRef } from '../lib/types'

/** The longest side of the copy shown in lists, in pixels: sharp on a phone, light to decode. */
const THUMB = 720

/**
 * A smaller copy of a picture, made here and kept here. A camera's original
 * is several megabytes and twelve million pixels; decoding a list of those
 * on a phone is slow and heavy, and the list never shows them that large.
 */
async function makeThumb(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function') return null
  try {
    const bmp = await createImageBitmap(blob)
    const scale = Math.min(1, THUMB / Math.max(bmp.width, bmp.height))
    if (scale === 1) {
      bmp.close()
      return null
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85))
  } catch {
    return null
  }
}

async function load(backend: Backend, id: string, size: 'thumb' | 'full'): Promise<Blob | null> {
  if (size === 'thumb') {
    const saved = await backend.savedThumb(id).catch(() => null)
    if (saved) return saved
  }
  const full = await backend.photo(id).catch(() => null)
  if (!full || size === 'full') return full
  const thumb = await makeThumb(full)
  if (thumb) await backend.saveThumb(id, thumb).catch(() => undefined)
  return thumb ?? full
}

type State = { status: 'loading' } | { status: 'shown'; url: string } | { status: 'missing' }

/** An object URL for a picture, let go of when it is no longer shown. */
function usePhoto(id: string, size: 'thumb' | 'full'): State {
  const { backend } = useStore()
  const [state, setState] = useState<State>({ status: 'loading' })
  useEffect(() => {
    let live = true
    let url = ''
    setState({ status: 'loading' })
    void load(backend, id, size).then((blob) => {
      if (!live) return
      if (!blob) return setState({ status: 'missing' })
      url = URL.createObjectURL(blob)
      setState({ status: 'shown', url })
    })
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [backend, id, size])
  return state
}

function Thumb({ photo, label, onOpen }: { photo: PhotoRef; label: string; onOpen: () => void }) {
  const state = usePhoto(photo.id, 'thumb')
  return (
    <button type="button" className="ph" aria-label={label} onClick={onOpen} disabled={state.status === 'missing'}>
      {state.status === 'shown' && <img src={state.url} alt="" decoding="async" />}
      {state.status === 'missing' && (
        <span className="miss"><ImageOff size={18} aria-hidden="true" /> Not on this device yet</span>
      )}
    </button>
  )
}

function Full({ photo }: { photo: PhotoRef }) {
  const state = usePhoto(photo.id, 'full')
  if (state.status === 'shown') return <img src={state.url} alt="" />
  return <p className="miss">{state.status === 'loading' ? 'Opening the photo…' : 'This photo is not on this device yet.'}</p>
}

/**
 * A note's pictures. In the list they are small copies; opening one shows the
 * original at full size, and the arrow keys step through the rest.
 */
export function PhotoStrip({ photos, about }: { photos: PhotoRef[]; about: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open !== null && !d.open) d.showModal()
    if (open === null && d.open) d.close()
  }, [open])

  const step = (by: number) => setOpen((i) => (i === null ? i : (i + by + photos.length) % photos.length))

  return (
    <>
      <div className={photos.length === 1 ? 'jphotos one' : 'jphotos'}>
        {photos.map((p, i) => (
          <Thumb
            key={p.id}
            photo={p}
            label={`Open photo ${i + 1} of ${photos.length} from ${about}`}
            onOpen={() => setOpen(i)}
          />
        ))}
      </div>
      <dialog
        ref={dialog}
        className="lightbox"
        aria-label={open === null ? 'Photo' : `Photo ${open + 1} of ${photos.length} from ${about}`}
        onClose={() => setOpen(null)}
        onClick={(e) => e.target === e.currentTarget && setOpen(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') step(1)
          if (e.key === 'ArrowLeft') step(-1)
        }}
      >
        {open !== null && (
          <>
            <div className="lbImg"><Full photo={photos[open]} /></div>
            <div className="lbBar">
              {photos.length > 1 && (
                <button type="button" className="icon" aria-label="Previous photo" onClick={() => step(-1)}>
                  <ChevronLeft size={20} />
                </button>
              )}
              <span>{photos.length > 1 ? `${open + 1} of ${photos.length}` : ''}</span>
              {photos.length > 1 && (
                <button type="button" className="icon" aria-label="Next photo" onClick={() => step(1)}>
                  <ChevronRight size={20} />
                </button>
              )}
              <button type="button" className="icon" aria-label="Close the photo" autoFocus onClick={() => setOpen(null)}>
                <X size={20} />
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}

/**
 * A file on a note, as a chip. Tapping it saves it to the device, where the
 * phone or computer opens it in its own viewer: the page's security policy
 * shows no PDF or document inside it, and need not.
 */
function FileChip({ file, about }: { file: PhotoRef; about: string }) {
  const { backend } = useStore()
  const [state, setState] = useState<'idle' | 'opening' | 'missing'>('idle')
  const name = fileNameFor(file)

  async function save() {
    setState('opening')
    const blob = await backend.photo(file.id).catch(() => null)
    if (!blob) return setState('missing')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.rel = 'noopener'
    document.body.append(a)
    a.click()
    a.remove()
    // Long enough for the browser to have read it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setState('idle')
  }

  return (
    <li>
      <button
        type="button"
        className={state === 'missing' ? 'fchip miss' : 'fchip'}
        aria-busy={state === 'opening'}
        onClick={() => void save()}
      >
        {/* The name read out starts with what is shown, then says what it is and whose. */}
        <span className="sr">Save </span>
        <ChipText file={file} />
        <span className="sr">{`(${kindOf(file)}) from ${about}`}</span>
        {state === 'missing' && <>{' '}<span className="fsize">Not on this device yet</span></>}
      </button>
    </li>
  )
}

/** Everything attached to a note: its pictures as a strip, its other files as chips. */
export function NoteAttachments({ files, about }: { files: PhotoRef[]; about: string }) {
  const pictures = files.filter(isPicture)
  const others = files.filter((f) => !isPicture(f))
  return (
    <>
      {pictures.length > 0 && <PhotoStrip photos={pictures} about={about} />}
      {others.length > 0 && (
        <ul className="fileChips" aria-label={`Files on ${about}`}>
          {others.map((f) => <FileChip key={f.id} file={f} about={about} />)}
        </ul>
      )}
    </>
  )
}
