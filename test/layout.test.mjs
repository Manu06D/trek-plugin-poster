import test from 'node:test'
import assert from 'node:assert/strict'
import { FRAME, History, fitTrip, frameAll, framed, newPhoto, newPoster, openPoster, overlapping, placePhotos, stepFor, withGps, withPage, withRoom, withStyle, withView } from '../src/doc.js'
import { anchors, areas, photoSpot, shownSteps } from '../src/draw.js'
import { tilesFor, unwrap } from '../src/geo.js'
import { autoPlace } from '../src/place.js'
import { FORMATS, boundsOf, pageOf, photoDpi, pictureSize, sourceRect } from '../src/print.js'

const step = (key, lat, lng, more) => ({ key, place: key, name: key, lat, lng, day: 1, date: '2026-05-01', until: '2026-05-01', planned: true, ...more })
const trip = { trip: { id: 1, title: 'Test' }, steps: [step('a', 41.1, -8.6), step('b', 38.7, -9.1, { date: '2026-05-03', until: '2026-05-04' }), step('c', 37.4, -6, { date: '2026-05-06', until: '2026-05-06' })] }
const cross = (a, b) => a.x < b.x + b.w - .01 && b.x < a.x + a.w - .01 && a.y < b.y + b.h - .01 && b.y < a.y + a.h - .01
const pairs = (list) => list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b]))
const photos = (n) => Array.from({ length: n }, (_, i) => newPhoto(`p${i}`, { file: i }, { w: [4000, 3000, 3000, 5000][i % 4], h: [3000, 4000, 3000, 2000][i % 4], step: 'abc'[i % 3], shape: ['rect', 'polaroid', 'circle', 'rounded'][i % 4] }))

test('photos are first placed without overlap, inside the page, off the markers and the text area', () => {
  for (const orient of ['portrait', 'landscape']) for (const n of [1, 9, 24]) {
    const base = withPage(newPoster(trip), 'a3', orient), { doc, crowded } = placePhotos(base, trip, photos(n))
    const page = pageOf('a3', orient), boxes = doc.photos.map(boundsOf), { free } = areas(doc, page)
    assert.equal(crowded, 0); assert.equal(boxes.length, n)
    for (const [a, b] of pairs(boxes)) assert.ok(!cross(a, b), `${n} photos, ${orient}`)
    for (const b of boxes) {
      assert.ok(b.x >= free.x && b.y >= free.y && b.x + b.w <= free.x + free.w && b.y + b.h <= free.y + free.h)
      for (const s of shownSteps(doc, trip, page, doc.view)) assert.ok(!cross(b, { x: s.x - 6, y: s.y - 6, w: 12, h: 12 }))
    }
  }
})
test('a photo lands nearer to its own step than to the others, and those already placed do not move', () => {
  const { doc } = placePhotos(newPoster(trip), trip, photos(3))
  const at = shownSteps(doc, trip, pageOf(doc.format, doc.orient), doc.view), d = (p, s) => Math.hypot(p.x - s.x, p.y - s.y)
  for (const p of doc.photos) assert.equal(at.reduce((a, s) => (d(p, s) < d(p, a) ? s : a)).key, p.step)
  const more = placePhotos(doc, trip, [newPhoto('new', { file: 9 }, { w: 3000, h: 2000, step: 'b' })]).doc
  assert.deepEqual(more.photos.slice(0, 3), doc.photos)
})
test('every default frame is placed by its real size, turned photos included', () => {
  for (const shape of ['rect', 'square', 'rounded', 'circle', 'polaroid']) for (const size of ['S', 'M', 'L']) for (const width of [0, 16]) {
    const frame = { shape, size, outline: { color: '#112233', width } }
    const list = photos(8).map((p, i) => ({ ...p, ...framed(frame), rot: i % 2 ? 30 : 0 }))
    const { doc, crowded } = placePhotos(newPoster(trip), trip, list)
    assert.equal(crowded, 0); assert.equal(overlapping(doc), 0, `${shape} ${size} ${width}`)
  }
})
test('one frame for all photos: only the frame changes, in one step', () => {
  const mine = { rot: 12, caption: 'Hi', hidden: true, crop: { zoom: 1.5, fx: .2, fy: .9, ratio: 1.5 } }
  let doc = placePhotos(newPoster(trip), trip, photos(4)).doc
  doc = { ...doc, photos: doc.photos.map((p, i) => (i ? p : { ...p, ...mine })), frame: { shape: 'square', size: 'S', outline: { color: '#ff0000', width: 10 } } }
  const hist = new History(doc)
  hist.set(frameAll(doc))
  for (const [i, p] of hist.doc.photos.entries()) {
    const was = doc.photos[i]
    assert.deepEqual([p.shape, p.size, p.outline], ['square', 130, { color: '#ff0000', width: 10 }])
    for (const k of ['x', 'y', 'rot', 'caption', 'hidden', 'step', 'w', 'h', 'src']) assert.deepEqual(p[k], was[k], k)
    assert.deepEqual(p.crop, { ...was.crop, ratio: null })
  }
  hist.undo()
  assert.equal(hist.doc, doc)
})
test('a square is a 1:1 crop around the focal point; back to a rectangle the whole photo returns', () => {
  const page = pageOf('a4', 'portrait'), wide = newPhoto('p', { file: 1 }, { w: 1200, h: 800 }), square = { ...wide, shape: 'square' }
  assert.deepEqual(sourceRect(square), { x: 200, y: 0, w: 800, h: 800 })
  assert.deepEqual(sourceRect({ ...square, crop: { ...square.crop, fx: 1 } }), { x: 400, y: 0, w: 800, h: 800 })
  assert.deepEqual(pictureSize(square), { w: 190, h: 190 })
  assert.deepEqual(sourceRect({ ...square, shape: 'rect' }), { x: 0, y: 0, w: 1200, h: 800 })
  // Same long side on paper from fewer pixels: the warning has to know.
  assert.ok(photoDpi(square, page) < photoDpi(wide, page))
  assert.equal(photoDpi(square, page), Math.round(800 / (190 * .21 / 25.4)))
})
test('the usual frame starts a new poster, and leaves older posters as they were', () => {
  const frame = { shape: 'circle', size: 'L', outline: { color: '#000000', width: 0 } }, mine = { ...trip, frame }
  assert.deepEqual(newPoster(mine).frame, frame)
  assert.deepEqual(newPoster(trip).frame, FRAME)
  const { frame: _, ...old } = placePhotos(newPoster(trip), trip, photos(4)).doc, open = openPoster(JSON.parse(JSON.stringify(old)), mine)
  assert.deepEqual(open.frame, FRAME)
  assert.deepEqual({ ...open, frame: undefined }, { ...old, frame: undefined })
})
test('when nothing is free the photo is still placed and reported', () => {
  const area = { x: 0, y: 0, w: 100, h: 100 }
  const [s] = autoPlace([{ id: 'x', w: 50, h: 50, ax: 50, ay: 50 }], { area, blocked: [area] })
  assert.equal(s.crowded, true)
  assert.ok(s.x > 0 && s.x < 100)
})
test('a photo finds its step by linked place, then position, then date, then the chosen one', () => {
  assert.equal(stepFor({ places: ['b'], lat: 37.4, lng: -6 }, trip, 'a'), 'b')
  assert.equal(stepFor({ lat: 37.5, lng: -6.1, taken: '2026-05-01T10:00' }, trip, 'a'), 'c')
  assert.equal(stepFor({ taken: '2026-05-04T10:00' }, trip, 'a'), 'b')
  assert.equal(stepFor({ taken: '2030-01-01T10:00' }, trip, 'c'), 'c')
  assert.equal(stepFor({}, trip, ''), 'a')
  assert.equal(stepFor({}, { steps: [] }, ''), null)
})
test('an empty trip still gives a poster', () => {
  const empty = { trip: { id: 1, title: '' }, steps: [] }, doc = newPoster(empty)
  assert.ok(doc.view.s > 0)
  const placed = placePhotos(doc, empty, photos(5).map((p) => ({ ...p, step: null }))).doc
  for (const [a, b] of pairs(placed.photos.map(boundsOf))) assert.ok(!cross(a, b))
})

test('print sizes in pixels', () => {
  const px = (f, o = 'portrait') => { const p = pageOf(f, o); return [p.pxW, p.pxH, p.dpi] }
  assert.deepEqual(px('a4'), [2480, 3508, 300])
  assert.deepEqual(px('a3'), [3508, 4961, 300])
  assert.deepEqual(px('a3', 'landscape'), [4961, 3508, 300])
  assert.deepEqual(px('30x40'), [3543, 4724, 300])
  assert.deepEqual(px('50x70'), [3937, 5512, 200])
  for (const f of Object.values(FORMATS)) assert.ok(f.dpi >= (f.h <= 420 ? 300 : 200))
})
test('photo resolution follows its printed size, its crop and the paper', () => {
  const p = newPhoto('x', {}, { w: 3000, h: 2000, size: 1000 / 2.1 }) // 100 mm wide on A4
  assert.equal(photoDpi(p, pageOf('a4', 'portrait')), 762)
  assert.equal(photoDpi(p, pageOf('50x70', 'portrait')), 320)
  assert.equal(photoDpi({ ...p, crop: { ...p.crop, zoom: 2 } }, pageOf('a4', 'portrait')), 381)
})
test('photos keep their ratio unless told otherwise; the crop follows the focal point', () => {
  const p = newPhoto('x', {}, { w: 3000, h: 2000 })
  assert.equal(pictureSize(p).w / pictureSize(p).h, 1.5)
  assert.deepEqual(sourceRect(p), { x: 0, y: 0, w: 3000, h: 2000 })
  assert.deepEqual(sourceRect({ ...p, crop: { zoom: 1, fx: 1, fy: 0, ratio: 1 } }), { x: 1000, y: 0, w: 2000, h: 2000 })
  assert.equal(pictureSize({ ...p, shape: 'circle' }).w, pictureSize({ ...p, shape: 'circle' }).h)
})

test('a poster saved and read back is the same, and gains what a newer version adds', () => {
  const { doc } = placePhotos(newPoster(trip), trip, photos(4))
  assert.deepEqual(openPoster(JSON.parse(JSON.stringify(doc)), trip), doc)
  const old = JSON.parse(JSON.stringify(doc)); delete old.route.flights; delete old.texts.subtitle
  assert.deepEqual(openPoster(old, trip), doc)
})
test('undo and redo go through whole gestures', () => {
  const h = new History({ n: 0 })
  h.set({ n: 1 }, 'drag'); h.set({ n: 2 }, 'drag'); h.seal(); h.set({ n: 3 }, 'drag')
  h.undo(); assert.equal(h.doc.n, 2)
  h.undo(); assert.equal(h.doc.n, 0)
  h.redo(); assert.equal(h.doc.n, 2)
  h.set({ n: 9 }); h.redo(); assert.equal(h.doc.n, 9)
})
test('a style changes its own colours and leaves the chosen ones', () => {
  const doc = newPoster(trip), mine = { ...doc, route: { ...doc.route, color: '#00ff00' } }, dark = withStyle(mine, 'dark')
  assert.equal(dark.route.color, '#00ff00')
  assert.notEqual(dark.texts.title.color, doc.texts.title.color)
  assert.deepEqual(withStyle(dark, 'light'), mine)
})
test('a route over the date line stays in one piece', () => {
  const [a, b, c] = unwrap([{ lat: -36.8, lng: 174.7 }, { lat: 21.3, lng: -157.8 }, { lat: 37.7, lng: -122.4 }], null)
  assert.ok(b.x > a.x && c.x > b.x && c.x - a.x < .25)
  const pacific = { trip: { title: '' }, steps: [step('a', -36.8, 174.7), step('b', 37.7, -122.4)] }, page = pageOf('a3', 'portrait')
  const view = fitTrip(newPoster(pacific), pacific, page)
  for (const t of tilesFor(view, page)) assert.ok(t.x >= 0 && t.x < 2 ** t.z)
})
test('no framing asks for more than 90 tiles', () => {
  for (const o of ['portrait', 'landscape']) { const page = pageOf('50x70', o); for (let e = 0; e < 14; e += .13) assert.ok(tilesFor({ x: .513, y: .377, s: 1 / 1000 / 2 ** e }, page).length <= 90) }
})
test('turning the page keeps the photos off the texts and inside the page', () => {
  const { doc } = placePhotos(newPoster(trip), trip, photos(9))
  for (const format of Object.keys(FORMATS)) {
    const next = withRoom(withPage(doc, format, 'landscape'), { border: 52, band: { ...doc.band, h: 300 } }), { free } = areas(next, pageOf(format, 'landscape'))
    for (const b of next.photos.map(boundsOf)) assert.ok(b.x >= free.x - .01 && b.y >= free.y - .01 && b.x + b.w <= free.x + free.w + .01 && b.y + b.h <= free.y + free.h + .01, format)
  }
})

test('a photo with a GPS position goes beside that spot, not beside its step', () => {
  const spot = { lat: 40, lng: -5.2, step: 'c' }, [one, two] = photos(2)
  const { doc } = placePhotos(newPoster(trip), trip, [{ ...one, ...spot }, { ...two, step: 'c' }]), page = pageOf(doc.format, doc.orient)
  const steps = shownSteps(doc, trip, page, doc.view), at = anchors(doc, page, doc.view, steps), q = photoSpot(doc, doc.photos[0], page, doc.view)
  assert.deepEqual(at(doc.photos[0]), q); assert.equal(at(doc.photos[1]).key, 'c')
  const b = boundsOf(doc.photos[0]), gap = Math.hypot(Math.max(b.x - q.x, 0, q.x - b.x - b.w), Math.max(b.y - q.y, 0, q.y - b.y - b.h))
  assert.ok(gap > 4 && gap < 45, `beside the dot, not on it: ${gap}`)
  // Off for this photo, off for the poster, or outside the map: back to the step.
  for (const [d, p] of [[doc, { gps: false }], [{ ...doc, gps: false }, {}], [doc, { lat: 10, lng: 60 }]]) assert.equal(anchors(d, page, d.view, steps)({ ...doc.photos[0], ...p }).key, 'c')
  // Taken at the step itself: the marker is enough.
  assert.equal(at({ ...doc.photos[0], lat: 41.1, lng: -8.6 }).key, 'a')
})
test('an older poster keeps its photos until GPS placement is turned on; only those with a position then move', () => {
  const [one, two] = photos(2), { gps: _, ...old } = placePhotos({ ...newPoster(trip), gps: false }, trip, [{ ...one, lat: 40, lng: -5.2 }, two]).doc
  const open = openPoster(JSON.parse(JSON.stringify(old)), trip)
  assert.equal(open.gps, false); assert.deepEqual(open.photos, old.photos)
  const { doc } = withGps(open, trip, true)
  assert.notDeepEqual(doc.photos[0], open.photos[0]); assert.deepEqual(doc.photos[1], open.photos[1])
  assert.deepEqual(withGps(doc, trip, false).doc, { ...doc, gps: false })
})

test('the photos follow the map: each keeps its distance to its place, moved or zoomed, and comes back exactly', () => {
  const list = photos(4), { doc } = placePhotos(newPoster(trip), trip, [{ ...list[0], lat: 40, lng: -5.2 }, list[1], { ...list[2], step: null }, list[3]])
  const page = pageOf(doc.format, doc.orient), { view } = doc, close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`)
  const moved = withView(doc, trip, { ...view, x: view.x - 100 * view.s, y: view.y + 40 * view.s })
  moved.photos.forEach((p, i) => { close(p.x, doc.photos[i].x + 100); close(p.y, doc.photos[i].y - 40) })
  const zoomed = withView(doc, trip, { ...view, s: view.s / 2 }), link = (d, p) => { const a = anchors(d, page, d.view, shownSteps(d, trip, page, d.view))(p); return [p.x - a.x, p.y - a.y] }
  for (const i of [0, 1, 3]) { const [x, y] = link(doc, doc.photos[i]), [u, v] = link(zoomed, zoomed.photos[i]); close(u, x); close(v, y); assert.equal(zoomed.photos[i].size, doc.photos[i].size) }
  close(zoomed.photos[2].x - page.W / 2, 2 * (doc.photos[2].x - page.W / 2)) // no place of its own: pinned to the map
  withView(zoomed, trip, view).photos.forEach((p, i) => { close(p.x, doc.photos[i].x); close(p.y, doc.photos[i].y) })
})
