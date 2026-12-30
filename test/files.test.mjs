import test from 'node:test'
import assert from 'node:assert/strict'
import { cut } from '../src/api.js'
import { readExif } from '../src/exif.js'
import { dictionaries } from '../src/i18n.js'
import { ascii85, buildPdf, pngWithDpi } from '../src/pdf.js'

const decode85 = (text) => {
  const out = []
  let group = []
  for (const ch of text.replace(/~>$/, '')) {
    if (ch === 'z') { out.push(0, 0, 0, 0); continue }
    group.push(ch.charCodeAt(0) - 33)
    if (group.length === 5) { const v = group.reduce((n, d) => n * 85 + d, 0); out.push(v / 2 ** 24 & 255, v / 2 ** 16 & 255, v / 256 & 255, v & 255); group = [] }
  }
  if (group.length) { const n = group.length; while (group.length < 5) group.push(84); const v = group.reduce((a, d) => a * 85 + d, 0); out.push(...[v / 2 ** 24 & 255, v / 2 ** 16 & 255, v / 256 & 255].slice(0, n - 1)) }
  return Uint8Array.from(out)
}
test('ASCII85 can be read back at any length', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 999]) { const b = Uint8Array.from({ length: n }, (_, i) => (i % 7 ? i * 37 : 0)); assert.deepEqual(decode85(new TextDecoder().decode(ascii85(b))), b) }
  assert.equal(new TextDecoder().decode(ascii85(new Uint8Array(4))), 'z~>')
})
test('the PDF is plain ASCII, has the paper size, and its table points at its objects', () => {
  const pdf = buildPdf(Uint8Array.from([255, 216, 255, 217, 0, 1]), { pxW: 10, pxH: 20, mmW: 500, mmH: 700, title: 'Été à Évora (2026) 🎒' })
  assert.match(pdf, /^[\n\x20-\x7e]*$/)
  assert.match(pdf, /MediaBox \[0 0 1417\.323 1984\.252\]/)
  const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
  offsets.forEach((o, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, o)))
  assert.equal(pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)[1])).slice(0, 4), 'xref')
})
test('requests stay under TREK\'s 100 kB, whatever the text holds', () => {
  const text = 'ab"\\'.repeat(60000), parts = cut(text)
  assert.equal(parts.join(''), text)
  for (const [seq, data] of parts.entries()) assert.ok(Buffer.byteLength(JSON.stringify({ id: 'x'.repeat(36), seq, data })) < 100000)
})
test('the PNG says how large it prints', () => {
  const png = Uint8Array.from({ length: 60 }, (_, i) => i), out = Buffer.concat(pngWithDpi(png, 300))
  assert.equal(out.length, 81)
  assert.equal(out.toString('latin1', 37, 41), 'pHYs')
  assert.equal(out.readUInt32BE(41), 11811)
})
test('EXIF: date and position, or nothing', () => {
  // Little-endian TIFF with DateTimeOriginal and a GPS block, 38°30'00"N 9°15'00"W.
  const b = Buffer.alloc(260); let o = 0
  const u16 = (v) => { b.writeUInt16LE(v, o); o += 2 }, u32 = (v) => { b.writeUInt32LE(v, o); o += 4 }, tag = (t, k, n, v) => { u16(t); u16(k); u32(n); u32(v) }
  b.write('II'); o = 2; u16(42); u32(8)
  u16(2); tag(0x8769, 4, 1, 40); tag(0x8825, 4, 1, 60); u32(0)
  o = 40; u16(1); tag(0x9003, 2, 20, 120); u32(0)
  o = 60; u16(4); tag(1, 2, 2, 78); tag(2, 5, 3, 140); tag(3, 2, 2, 87); tag(4, 5, 3, 164); u32(0)
  b.write('2026:05:03 14:07:09\0', 120, 'latin1')
  o = 140; for (const v of [38, 1, 30, 1, 0, 1, 9, 1, 15, 1, 0, 1]) u32(v)
  const head = Buffer.from([255, 216, 255, 225, 1, 12, 69, 120, 105, 102, 0, 0])
  const jpg = Uint8Array.from(Buffer.concat([head, b, Buffer.from([255, 217])]))
  assert.deepEqual(readExif(jpg.buffer), { taken: '2026-05-03T14:07', lat: 38.5, lng: -9.25 })
  assert.deepEqual(readExif(Uint8Array.from([255, 216, 255, 225, 9]).buffer), {})
  assert.deepEqual(readExif(new ArrayBuffer(0)), {})
})
test('French and English have the same texts', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : `${p}${k}${Array.isArray(v) ? '[]' : ''}`)).sort()
  assert.deepEqual(keys(dictionaries.fr), keys(dictionaries.en))
})
test('a map view given up on does not leave holes in the next one', async () => {
  const { tileSource } = await import('../src/tiles.js')
  const tiles = Array.from({ length: 12 }, (_, i) => ({ z: 4, x: i, y: 1, id: `4/${i}/1` }))
  const source = tileSource({ fetch: async (url) => { await new Promise((r) => setTimeout(r, 5)); return url.endsWith('/planet') ? Response.json({ tiles: ['https://tiles.openfreemap.org/planet/v/{z}/{x}/{y}.pbf'] }) : new Response(new Uint8Array()) } })
  let first = true
  const a = source.load(tiles, { wanted: () => first })
  await new Promise((r) => setTimeout(r, 12))
  first = false
  const b = source.load(tiles)
  assert.equal((await b).failed, 0); await a
  assert.ok(tiles.every((t) => source.ready(t)))
})
