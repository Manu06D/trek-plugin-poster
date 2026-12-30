// Page sizes. Everything on a poster is placed in "units": the short side is always 1000 units, so
// a layout keeps its look when the format changes and the same drawing code serves screen and print.
export const FORMATS = {
  a4: { w: 210, h: 297, dpi: 300, label: 'A4', hint: '21 × 29.7 cm' },
  a3: { w: 297, h: 420, dpi: 300, label: 'A3', hint: '29.7 × 42 cm' },
  '30x40': { w: 300, h: 400, dpi: 300, label: '30 × 40 cm' },
  '40x50': { w: 400, h: 500, dpi: 250, label: '40 × 50 cm' },
  '50x70': { w: 500, h: 700, dpi: 200, label: '50 × 70 cm' },
}
export const SIZES = { S: 130, M: 190, L: 280 } // long side of a photo, in units
export const LOW_DPI = 150

export function pageOf(format, orient) {
  const f = FORMATS[format] ?? FORMATS.a4
  const land = orient === 'landscape'
  const mmW = land ? f.h : f.w, mmH = land ? f.w : f.h
  const mm = f.w / 1000 // millimetres in a unit
  const px = (v) => Math.round(v / 25.4 * f.dpi)
  return { W: mmW / mm, H: mmH / mm, mm, mmW, mmH, dpi: f.dpi, pxW: px(mmW), pxH: px(mmH) }
}

/** Width / height of the visible picture. A square and a circle crop to 1:1; otherwise the photo's own ratio. */
export const ratioOf = (p) => (p.shape === 'circle' || p.shape === 'square' ? 1 : p.crop.ratio || p.w / p.h)

/** Picture size in units. `size` is the long side, so S, M and L look alike in either direction. */
export function pictureSize(p) {
  const r = ratioOf(p)
  return r >= 1 ? { w: p.size, h: p.size / r } : { w: p.size * r, h: p.size }
}

/** The part of the source image that is shown, in source pixels. */
export function sourceRect(p) {
  const r = ratioOf(p)
  let w = p.w, h = p.h
  if (w / h > r) w = h * r
  else h = w / r
  w /= p.crop.zoom; h /= p.crop.zoom
  return { x: (p.w - w) * p.crop.fx, y: (p.h - h) * p.crop.fy, w, h }
}

/** Pixels per inch the photo really has once printed. */
export function photoDpi(p, page) {
  return Math.round(sourceRect(p).w / (pictureSize(p).w * page.mm / 25.4))
}

/** Margins the shape adds around the picture, in units. */
export function frameOf(p) {
  const s = p.size
  if (p.shape === 'polaroid') return { l: s * .05, r: s * .05, t: s * .05, b: s * .17 }
  const o = p.outline.width
  return { l: o, r: o, t: o, b: o }
}

/** Full size on paper, frame included, before rotation. (x, y) of a photo is the centre of this box. */
export function boxOf(p) {
  const s = pictureSize(p), f = frameOf(p)
  return { w: s.w + f.l + f.r, h: s.h + f.t + f.b }
}

/** Upright rectangle around the rotated photo. */
export function boundsOf(p) {
  const b = boxOf(p), a = (p.rot || 0) * Math.PI / 180
  const w = Math.abs(b.w * Math.cos(a)) + Math.abs(b.h * Math.sin(a))
  const h = Math.abs(b.w * Math.sin(a)) + Math.abs(b.h * Math.cos(a))
  return { x: p.x - w / 2, y: p.y - h / 2, w, h }
}
