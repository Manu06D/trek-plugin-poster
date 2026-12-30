// Pictures made smaller in the page, without holding up the editor.
import { ApiError } from './api.js'
import { lane } from './work.js'

const BANDS = 8
const large = lane(1) // a 48 megapixel photo takes 190 MB once decoded: one at a time

/** Draws `bitmap` on a canvas of its own, at most `longest` pixels long. In bands, with a breath between them: TREK allows no worker. */
async function reduce(bitmap, longest, background) {
  const f = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas'), W = canvas.width = Math.round(bitmap.width * f), H = canvas.height = Math.round(bitmap.height * f)
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) throw new ApiError('noCanvas')
  if (background) { c.fillStyle = background; c.fillRect(0, 0, W, H) }
  if (f === 1) c.drawImage(bitmap, 0, 0)
  else if (!('imageSmoothingQuality' in c)) {
    const small = await createImageBitmap(bitmap, { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' })
    c.drawImage(small, 0, 0); small.close()
  } else {
    c.imageSmoothingQuality = 'high'
    const h = Math.ceil(H / BANDS)
    for (let y = 0; y < H; y += h) {
      c.save(); c.beginPath(); c.rect(0, y, W, h); c.clip(); c.drawImage(bitmap, 0, 0, W, H); c.restore()
      c.getImageData(0, y, 1, 1) // has the band drawn now, not with the others
      await new Promise((r) => setTimeout(r))
    }
  }
  return canvas
}
async function open(blob) { try { return await createImageBitmap(blob) } catch { throw new ApiError('unreadable') } }

/** A small copy to draw while editing, and the size of the whole picture. */
export const preview = (blob, longest) => large(async () => {
  const bitmap = await open(blob)
  try { return { bitmap: await createImageBitmap(await reduce(bitmap, longest)), w: bitmap.width, h: bitmap.height } } finally { bitmap.close() }
})

/** Redrawn smaller: lighter to keep, and the original's hidden data, position included, stays out. With its small copy. */
export const shrink = (blob, longest, previewLongest) => large(async () => {
  const bitmap = await open(blob)
  let canvas
  try { canvas = await reduce(bitmap, longest, '#ffffff') } finally { bitmap.close() }
  const w = canvas.width, h = canvas.height
  const out = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', .87))
  if (!out) throw new ApiError('noCanvas')
  const small = await createImageBitmap(await reduce(canvas, previewLongest))
  canvas.width = canvas.height = 0
  return { blob: out, bitmap: small, w, h }
})
