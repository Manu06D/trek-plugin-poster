// Posters saved by version 0.8.0 with the framed style, which no longer exists. The file was written by that version.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { History, openPoster, withStyle } from '../src/doc.js'
import { areas } from '../src/draw.js'
import { boundsOf, pageOf } from '../src/print.js'
import { STYLES } from '../src/styles.js'

const { trip, posters } = JSON.parse(fs.readFileSync(new URL('posters/framed-0.8.0.json', import.meta.url)))
const open = (name) => openPoster(structuredClone(posters[name]), trip)
const words = (d) => Object.fromEntries(Object.entries(d.texts).map(([k, t]) => [k, t.text]))

test('a framed poster opens in the style it had before, or the first one', () => {
  assert.deepEqual(Object.fromEntries(Object.keys(posters).map((k) => [k, open(k).style])),
    { fromLight: 'light', fromTheme: 'theme_noir', withoutRoute: 'light', changedInside: 'sepia', heart: 'light', world: 'light', leftBefore: 'light', withoutMemory: 'light' })
})
test('nothing the user made is lost, and the wide border stays', () => {
  for (const [name, was] of Object.entries(posters)) {
    const doc = open(name), page = pageOf(doc.format, doc.orient), { band } = areas(doc, page)
    assert.deepEqual(words(doc), words(was), name)
    assert.deepEqual([doc.steps, doc.shape, doc.border, doc.borderColor, doc.format, doc.orient, doc.gps], [was.steps, was.shape, was.border, was.borderColor, was.format, was.orient, was.gps], name)
    if (name !== 'world') assert.deepEqual(doc.view, was.view, name)
    const own = (p) => ({ ...p, x: 0, y: 0, outline: { ...p.outline, color: '' } })
    assert.deepEqual(doc.photos.map(own), was.photos.map(own), name)
    for (const b of doc.photos.map(boundsOf)) assert.ok(name === 'world' || name === 'heart' || b.y + b.h <= band.y + .01, `${name}: no photo on the texts`)
    assert.equal(doc.kept?.framed ?? doc.kept?.margin, undefined, name)
    assert.ok(!JSON.stringify(doc).includes('framed_'), name)
    for (const c of [doc.route.color, doc.route.markerColor, doc.band.color, ...Object.values(doc.texts).map((t) => t.color)]) assert.match(c, /^#[0-9a-f]{6}$/i, name)
  }
})
test('the former look comes back, with what was chosen for the route since', () => {
  const light = open('fromLight'), noir = open('fromTheme'), bare = open('withoutRoute'), inside = open('changedInside')
  assert.deepEqual([light.route.color, light.texts.title.font, light.band.h, light.labels], ['#0055aa', 'outfit', 215, true])
  assert.deepEqual([noir.route.color, noir.texts.title.font, noir.band.fade, noir.photos[0].outline.color], [STYLES.theme_noir.route, 'oswald', true, STYLES.theme_noir.frame])
  assert.deepEqual([bare.route.line, bare.route.marker], ['hidden', 'none'])
  assert.deepEqual([inside.route.color, inside.border, inside.texts.title.color], ['#7700cc', 52, STYLES.sepia.ink])
})
test('it can then be edited, undone, saved and restyled like any other', () => {
  for (const name of Object.keys(posters)) {
    const doc = open(name), hist = new History(doc)
    hist.set({ ...doc, border: 0 }); hist.undo(); assert.equal(hist.doc, doc)
    assert.deepEqual(openPoster(JSON.parse(JSON.stringify(doc)), trip), doc, name)
    for (const style of ['theme_autumn', 'light']) assert.equal(withStyle(doc, style).style, style)
  }
})
