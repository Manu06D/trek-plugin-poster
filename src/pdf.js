// One-page PDF holding one JPEG, in ASCII only: TREK passes a plugin's answers on as text.
export function ascii85(bytes) {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 5 + 2)
  let o = 0
  for (let i = 0; i < bytes.length; i += 4) {
    const n = Math.min(4, bytes.length - i)
    let v = ((bytes[i] << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0
    if (v === 0 && n === 4) { out[o++] = 122; continue }
    for (let k = 4; k >= 0; k--) { out[o + k] = 33 + v % 85; v = Math.floor(v / 85) }
    o += n + 1
  }
  out[o++] = 126; out[o++] = 62
  return out.subarray(0, o)
}

export function buildPdf(jpeg, { pxW, pxH, mmW, mmH, title }) {
  const latin = new TextDecoder('latin1')
  const pt = (mm) => (mm / 25.4 * 72).toFixed(3)
  const hex = 'FEFF' + [...String(title)].flatMap((c) => c.length > 1 ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)]).map((c) => c.toString(16).padStart(4, '0')).join('').toUpperCase()
  const page = `q ${pt(mmW)} 0 0 ${pt(mmH)} 0 0 cm /P Do Q`
  const data = latin.decode(ascii85(jpeg))
  const parts = ['%PDF-1.4\n']
  const offsets = []
  let length = parts[0].length
  const add = (s) => { parts.push(s); length += s.length }
  const object = (...body) => { offsets.push(length); add(`${offsets.length} 0 obj\n`); body.forEach(add); add('\nendobj\n') }
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(mmW)} ${pt(mmH)}] /Resources << /XObject << /P 5 0 R >> >> /Contents 4 0 R >>`)
  object(`<< /Length ${page.length} >>\nstream\n${page}\nendstream`)
  object(`<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCII85Decode /DCTDecode] /Length ${data.length} >>\nstream\n`, data, '\nendstream')
  object(`<< /Title <${hex}> /Producer (Trip Poster for TREK) >>`)
  const xref = length
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return parts.join('')
}

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
/** Writes the print resolution into a PNG, so it opens at its paper size. */
export function pngWithDpi(png, dpi) {
  const chunk = new Uint8Array(21), d = new DataView(chunk.buffer), perMeter = Math.round(dpi / .0254)
  d.setUint32(0, 9); d.setUint32(4, 0x70485973); d.setUint32(8, perMeter); d.setUint32(12, perMeter); d.setUint8(16, 1)
  let c = 0xffffffff
  for (let i = 4; i < 17; i++) c = CRC[(c ^ chunk[i]) & 255] ^ (c >>> 8)
  d.setUint32(17, (c ^ 0xffffffff) >>> 0)
  return [png.subarray(0, 33), chunk, png.subarray(33)] // right after IHDR
}
