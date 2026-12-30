// Date and position from a JPEG's EXIF block. Anything unexpected gives an empty answer.
export function readExif(buffer) {
  try { return parse(new DataView(buffer)) } catch { return {} }
}
function parse(d) {
  if (d.getUint16(0) !== 0xffd8) return {}
  for (let at = 2; at + 4 < d.byteLength;) {
    const marker = d.getUint16(at), size = d.getUint16(at + 2)
    if (marker === 0xffe1 && d.getUint32(at + 4) === 0x45786966) return tiff(d, at + 10)
    if (marker === 0xffda || (marker & 0xff00) !== 0xff00) break
    at += 2 + size
  }
  return {}
}
function tiff(d, base) {
  const le = d.getUint16(base) === 0x4949
  const u16 = (o) => d.getUint16(base + o, le), u32 = (o) => d.getUint32(base + o, le)
  const tags = (o) => {
    const m = new Map()
    for (let i = 0, n = u16(o); i < n; i++) { const e = o + 2 + i * 12; m.set(u16(e), { count: u32(e + 4), at: e + 8 }) }
    return m
  }
  const text = (e) => {
    let s = ''
    for (let i = 0, o = e.count > 4 ? u32(e.at) : e.at; i < e.count; i++) { const c = d.getUint8(base + o + i); if (c) s += String.fromCharCode(c) }
    return s
  }
  const degrees = (e) => { const o = u32(e.at); return [0, 1, 2].reduce((n, i) => n + u32(o + i * 8) / (u32(o + i * 8 + 4) || 1) / 60 ** i, 0) }
  const out = {}
  const main = tags(u32(4))
  const exif = main.has(0x8769) ? tags(u32(main.get(0x8769).at)) : new Map()
  const when = exif.get(0x9003) ?? main.get(0x0132)
  const m = when && /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/.exec(text(when))
  if (m && m[1] > '1900') out.taken = `${m[1]}-${m[2]}-${m[3]}T${m[4]}`
  const gps = main.has(0x8825) ? tags(u32(main.get(0x8825).at)) : new Map()
  if (gps.has(2) && gps.has(4)) {
    const lat = degrees(gps.get(2)) * (gps.has(1) && text(gps.get(1)) === 'S' ? -1 : 1)
    const lng = degrees(gps.get(4)) * (gps.has(3) && text(gps.get(3)) === 'W' ? -1 : 1)
    if ((lat || lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) Object.assign(out, { lat, lng })
  }
  return out
}
