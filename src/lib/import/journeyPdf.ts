/**
 * The pages of a Journey PDF as lines and photos, for `readJourneyPages`.
 *
 * Loaded only when a PDF is chosen: PDF.js is large, and nothing else in
 * Anchor needs it. It runs in its own worker with forms and WebAssembly off,
 * the page's policy forbids evaluating code, and it draws nothing; the photos are taken from the page and saved as
 * JPEG at the size the PDF holds them.
 */

import { getDocument, GlobalWorkerOptions, OPS } from 'pdfjs-dist'
import type { PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { linesOf, type PdfPage, type TextItem } from './journey'

GlobalWorkerOptions.workerSrc = workerUrl

/** Smaller than this on the page, in points, and it is an icon, not a photo. */
const PHOTO_MIN = 64
type Matrix = [number, number, number, number, number, number]
const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
]

interface PdfImage {
  width: number
  height: number
  bitmap?: ImageBitmap
  data?: Uint8ClampedArray | Uint8Array
  kind?: number
}

function objectOf(page: PDFPageProxy, id: string): Promise<PdfImage | null> {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs
  return new Promise((resolve) => {
    try {
      store.get(id, (v: unknown) => resolve((v as PdfImage) ?? null))
    } catch {
      resolve(null)
    }
  })
}

/** The decoded picture as a JPEG file. */
async function toJpeg(img: PdfImage): Promise<Blob | null> {
  const { width, height } = img
  if (!width || !height) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0)
  } else if (img.data) {
    const rgba = new Uint8ClampedArray(width * height * 4)
    const src = img.data
    // PDF.js kinds: 1 one bit grey, 2 RGB, 3 RGBA.
    if (img.kind === 3) rgba.set(src.subarray(0, rgba.length))
    else if (img.kind === 2) {
      for (let i = 0, j = 0; j < rgba.length; i += 3, j += 4) {
        rgba[j] = src[i]; rgba[j + 1] = src[i + 1]; rgba[j + 2] = src[i + 2]; rgba[j + 3] = 255
      }
    } else return null
    ctx.putImageData(new ImageData(rgba, width, height), 0, 0)
  } else return null
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92))
}

async function photosOf(page: PDFPageProxy): Promise<Blob[]> {
  const ops = await page.getOperatorList()
  let ctm: Matrix = [1, 0, 0, 1, 0, 0]
  const stack: Matrix[] = []
  const ids: string[] = []
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i] as unknown[]
    if (fn === OPS.save) stack.push(ctm)
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm
    else if (fn === OPS.transform) ctm = mul(ctm, args as Matrix)
    else if (fn === OPS.paintImageXObject) {
      const w = Math.hypot(ctm[0], ctm[1])
      const h = Math.hypot(ctm[2], ctm[3])
      if (w >= PHOTO_MIN && h >= PHOTO_MIN && typeof args[0] === 'string') ids.push(args[0])
    }
  })
  const out: Blob[] = []
  for (const id of ids) {
    const img = await objectOf(page, id)
    const blob = img && (await toJpeg(img))
    if (blob) out.push(blob)
  }
  return out
}

/** Reads every page. `onPage` hears progress, for a long export. */
export async function readPdfPages(bytes: Uint8Array, onPage?: (done: number, of: number) => void): Promise<PdfPage[]> {
  const task = getDocument({
    data: bytes,
    enableXfa: false,
    useWasm: false,
    disableFontFace: true,
    verbosity: 0,
  })
  try {
    const doc = await task.promise
    const pages: PdfPage[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      const items: TextItem[] = []
      for (const it of content.items) {
        if (!('str' in it)) continue
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height })
      }
      pages.push({ lines: linesOf(items), images: await photosOf(page) })
      page.cleanup()
      onPage?.(n, doc.numPages)
    }
    return pages
  } finally {
    await task.destroy()
  }
}
