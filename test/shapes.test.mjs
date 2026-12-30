// The map cut to a shape, and the world map.
import test from 'node:test'
import assert from 'node:assert/strict'
import { newPhoto, newPoster, openPoster, placePhotos, settled, withPage, withShape, withStyle } from '../src/doc.js'
import { hasLine, onMap, shapeOf, shownSteps, worldColor } from '../src/draw.js'
import { toPage } from '../src/geo.js'
import { dictionaries } from '../src/i18n.js'
import { FORMATS, pageOf } from '../src/print.js'
import { SHAPES } from '../src/shapes.js'
import { STYLES } from '../src/styles.js'
import { contrastOf } from '../src/themes.js'

const step = (key, lat, lng) => ({ key, place: key, name: key, lat, lng, day: 1, date: '2026-05-01', until: '2026-05-01', planned: true })
const trip = { trip: { id: 1, title: 'Test' }, steps: [step('a', 41.1, -8.6), step('b', 38.7, -9.1), step('c', 36.7, -5.2), step('d', 37.2, -3.6)] }
const poster = () => placePhotos(newPoster(trip), trip, [0, 1].map((i) => newPhoto(`p${i}`, { file: i }, { w: 3000, h: 2000, step: 'ac'[i] }))).doc
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ${b}`)

test('every shape is named, stays on the map area, and frames the whole trip', () => {
  for (const l of ['en', 'fr']) assert.deepEqual(Object.keys(dictionaries[l].mapShapes), ['none', ...Object.keys(SHAPES), 'world'])
  for (const format of Object.keys(FORMATS)) for (const orient of ['portrait', 'landscape']) for (const style of ['light', 'theme_noir']) for (const kind of Object.keys(SHAPES)) {
    const doc = withShape(withStyle(withPage(newPoster(trip), format, orient), style), trip, kind), page = pageOf(format, orient), { points } = shapeOf(doc, page)
    const free = onMap({ ...doc, shape: null }, page), on = onMap(doc, page), name = `${kind} ${format} ${orient} ${style}`
    assert.ok(points.every(free), name)
    for (const s of shownSteps(doc, trip, page, doc.view)) assert.ok(on(s), `${name}: ${s.name}`)
  }
})
test('a shape keeps the style and the texts; “None” brings back the framing and the photos', () => {
  const doc = poster(), heart = withShape(doc, trip, 'heart'), back = withShape(withShape(withShape(heart, trip, 'world'), trip, 'star'), trip, null)
  assert.deepEqual([heart.style, heart.texts, heart.steps, heart.border], [doc.style, doc.texts, doc.steps, doc.border])
  assert.equal(back.shape, null); for (const k of ['x', 'y', 's']) near(back.view[k] / doc.view.s, doc.view[k] / doc.view.s)
  back.photos.forEach((p, i) => { near(p.x, doc.photos[i].x); near(p.y, doc.photos[i].y) })
  assert.equal(withShape(heart, trip, 'heart'), heart)
})
test('the world fits whole, wherever the texts and the paper go, and does not move', () => {
  for (const [format, orient] of [['a4', 'portrait'], ['50x70', 'landscape']]) for (const style of ['light', 'theme_ocean']) {
    const doc = settled(withPage(withStyle(withShape(poster(), trip, 'world'), style), format, orient), trip), page = pageOf(format, orient), on = onMap(doc, page)
    for (const m of [{ x: .031, y: .5 }, { x: 1.029, y: .5 }]) assert.ok(on(toPage(m, doc.view, page)), `${format} ${orient} ${style}`)
    assert.equal(settled(doc, trip), doc)
  }
})
test('lands show on the paper in every style, and a pale shape is outlined unless the user says no', () => {
  for (const style of Object.keys(STYLES)) { const doc = withStyle(poster(), style); assert.ok(contrastOf(worldColor(doc), doc.band.color) > 1.2, `${style}: ${worldColor(doc)}`) }
  const autumn = withShape(withStyle(poster(), 'theme_autumn'), trip, 'heart')
  assert.equal(hasLine(autumn), true); assert.equal(hasLine({ ...autumn, shape: { ...autumn.shape, line: false } }), false)
})
test('an older poster has no shape, and its credit at the bottom', () => {
  const { shape: _, credit: __, ...old } = poster(), open = openPoster(JSON.parse(JSON.stringify(old)), trip)
  assert.deepEqual([open.shape, open.credit], [null, 'bottom'])
})
