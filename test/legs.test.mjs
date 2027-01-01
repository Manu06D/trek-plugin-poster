// Labels on the lines between steps: what TREK knows of the transport, what each line says, where the label goes.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import steps from '../server/lib/steps.js'
import { fixtures, madeUpTracks } from '../scripts/samples.mjs'
import { newPoster, openPoster, withStyle } from '../src/doc.js'
import { legsOf, shownSteps, styleOf } from '../src/draw.js'
import { newFree, tripOf, withStep, withStepMoved, withoutStep } from '../src/free.js'
import { dictionaries } from '../src/i18n.js'
import { TRANSPORTS } from '../src/icons.js'
import { LABELS, closestAt, farFrom, labelOf, lengthOf, ownLooks, placeLabels, pointAt, withLeg, withSameLegs } from '../src/legs.js'
import { pageOf } from '../src/print.js'
import { contrastOf } from '../src/themes.js'
import { STYLES } from '../src/styles.js'
import { world } from './world.mjs'

const { tripSteps } = steps, all = fixtures(), by = (t) => tripSteps(t.days, t.places, t.reservations).steps.map((s) => s.by)
const open = (t) => ({ trip: { title: 'x' }, ...tripSteps(t.days, t.places, t.reservations) })
const lay = (doc, trip, recorded) => { const page = pageOf(doc.format, doc.orient); return legsOf(doc, page, doc.view, shownSteps(doc, trip, page, doc.view), recorded, trip.travel) }

test('the transport comes from the bookings, then from the way to travel chosen in TREK', () => {
  assert.deepEqual(by(all.trips[4]), ['plane', 'train', 'boat', 'car', 'plane', null])
  const t = structuredClone(all.trips[4])
  t.reservations[0].status = 'cancelled'
  t.days[2].assignments[0].leg_transport_mode = 'cycling'
  assert.deepEqual(by(t), [null, 'train', 'boat', 'car', 'plane', null], 'a booking wins over the mode')
  t.reservations = []
  assert.deepEqual(by(t), [null, null, 'bike', 'car', null, null])
  t.days[2].assignments[0].leg_transport_mode = 'plugin:x/y'
  assert.equal(by(t)[2], null, 'a way to travel we do not know')
})
test('a booking that goes elsewhere, on another day, or without places is not taken for a leg', () => {
  const t = structuredClone(all.trips[4])
  for (const change of [{ day_id: 4108, end_day_id: 4108 }, { endpoints: [] }, { endpoints: [t.reservations[0].endpoints[0], { role: 'to', sequence: 1, lat: 52.5, lng: 13.4 }] }, { endpoints: [{ lat: null, lng: null }, t.reservations[0].endpoints[1]] }, { type: 'hotel' }]) {
    assert.equal(by({ ...t, reservations: [{ ...t.reservations[0], ...change }] })[0], null, JSON.stringify(change))
  }
  const [from, to] = t.reservations[0].endpoints, stop = { role: 'stop', sequence: 1, lat: 45.63, lng: 8.72 }
  assert.equal(by({ ...t, reservations: [{ ...t.reservations[0], endpoints: [{ ...to, sequence: 2 }, stop, from] }] })[0], 'plane', 'a flight with a stop')
})
test('hidden steps: the transport is kept only if it is the same all the way', () => {
  const trip = open(all.trips[4]), doc = newPoster(trip)
  doc.steps = { a4001: { hidden: true } }
  assert.deepEqual(lay(doc, trip).map((l) => l.by), [null, 'boat', 'car', 'plane'])
  const car = { ...trip, steps: trip.steps.map((s) => ({ ...s, by: 'car' })) }
  assert.equal(lay(doc, car)[0].by, 'car')
})
test('the page gets the transport, and still opens if bookings cannot be read', async () => {
  const { as } = await world()
  assert.equal((await as(1)('GET', '/trip', { trip: 1 })).steps[0].by, null)
})
test('posters made before have no label and change nothing else', () => {
  const made = JSON.parse(fs.readFileSync(new URL('./posters/framed-0.8.0.json', import.meta.url))).posters, trip = open(all.trips[1])
  for (const saved of Object.values(made)) {
    const doc = openPoster(saved, trip)
    assert.deepEqual(doc.route.legs, LABELS)
    assert.ok(lay(doc, trip).every((l) => { const x = labelOf(doc.route.legs, l); return !x.icon && !x.words }))
  }
})
test('one line takes what it does not say from all the others, and goes back to it', () => {
  const leg = { key: 'a>b', by: 'train' }, icons = { ...LABELS, show: 'icon' }
  assert.equal(labelOf(icons, leg).icon, 'train')
  assert.equal(labelOf(icons, { key: 'x>y', by: null }).icon, 'other')
  const same = { ...icons, text: 'same' }, own = (more) => ({ ...leg, own: more })
  assert.deepEqual([labelOf(same, own({ show: 'both', icon: 'boat' })).icon, labelOf(same, own({ show: 'both' })).words, labelOf(same, leg).words], ['boat', 'same', ''])
  assert.deepEqual([labelOf(same, own({ show: 'both', text: '', at: .2 })).words, labelOf(same, own({ at: .2 })).at], ['', .2], 'an emptied text stays empty')
  assert.equal(labelOf({ ...LABELS, show: 'text', text: 'x'.repeat(99) }, leg).words.length, 30)
  assert.ok(Object.keys(dictionaries.en.legs.icons).every((k) => TRANSPORTS[k] && dictionaries.fr.legs.icons[k]))
  assert.equal(Object.keys(TRANSPORTS).length, Object.keys(dictionaries.en.legs.icons).length)
})
test('a theme changes the colours, not the labels', () => {
  const trip = open(all.trips[4]), doc = newPoster(trip)
  doc.route = { ...doc.route, legs: { ...LABELS, show: 'both', size: 20 }, each: { a4001: { text: '2 h', color: '#112233' } } }
  assert.deepEqual((({ legs, each }) => [legs, each])(withStyle(withStyle(doc, 'theme_noir'), 'atlas').route), [doc.route.legs, doc.route.each])
})
test('the words of a label read well on all 24 styles', () => {
  for (const style of Object.keys(STYLES)) { const st = styleOf({ style }); assert.ok(contrastOf(st.small ?? st.ink, st.halo) >= 4.5, style) }
})
test('straight and curved lines: the label is on them, hidden ones have none', () => {
  const trip = open(all.trips[4]), doc = newPoster(trip)
  doc.route = { ...doc.route, line: 'straight', each: { a4001: { line: 'curve' }, a4002: { line: 'hidden' } } }
  const [a, b, c] = lay(doc, trip), m = pointAt(a.path, .5), k = pointAt(c.path, .5)
  assert.equal(b.path, null)
  assert.ok(Math.abs(k.x - (c.a.x + c.b.x) / 2) < .01 && Math.abs(k.y - (c.a.y + c.b.y) / 2) < .01)
  assert.ok(Math.hypot(m.x - (a.a.x + a.b.x) / 2, m.y - (a.a.y + a.b.y) / 2) > 5, 'off the chord, on the curve')
  for (const at of [0, .13, .5, .8, 1]) assert.ok(Math.abs(closestAt(a.path, pointAt(a.path, at)) - at) < .002)
})
test('a break in a recording is jumped over, a label never lands in it', () => {
  const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 90, y: 0, jump: true }, { x: 100, y: 0 }]
  assert.equal(lengthOf(path), 20)
  for (let i = 0; i <= 20; i++) { const { x } = pointAt(path, i / 20); assert.ok(x <= 10 || x >= 90, String(x)) }
  assert.ok(closestAt(path, { x: 91, y: 3 }) > .5)
})
test('a recorded route: each leg finds its part of it, in the order of the steps', () => {
  const trip = open(all.trips[1]), base = newPoster(trip), doc = { ...base, steps: {}, route: { ...base.route, source: 'recorded' } }
  const runs = madeUpTracks().map((s) => ({ m: 'g', p: s.map((p) => [p.lat, p.lng]) }))
  const legs = lay(doc, trip, runs)
  assert.equal(legs.length, 8)
  for (const l of legs) { assert.ok(l.path, l.key); assert.ok(Math.hypot(l.path[0].x - l.a.x, l.path[0].y - l.a.y) < 3 && Math.hypot(l.path.at(-1).x - l.b.x, l.path.at(-1).y - l.b.y) < 3, l.key) }
  // There and back: the second passage by the same town is not taken for the first.
  const back = { ...trip, steps: [...trip.steps.slice(0, 2), { ...trip.steps[0], key: 'again' }] }, there = runs[0].p
  const two = lay(doc, back, [{ m: 'g', p: there }, { m: 'g', p: [...there].reverse() }])
  assert.ok(two.every((l) => l.path) && Math.abs(lengthOf(two[0].path) - lengthOf(two[1].path)) < 2)
  // Not recorded: no line there, so no label, and the others keep theirs.
  const some = lay(doc, trip, runs.filter((_, i) => i !== 3))
  assert.deepEqual(some.map((l) => Boolean(l.path)).filter(Boolean).length >= 6, true)
  assert.deepEqual(lay(doc, trip, null).map((l) => l.path), Array(8).fill(null))
})
test('a recorded flight carries the label of the leg it makes, if flights are drawn', () => {
  const trip = open(all.trips[4]), base = newPoster(trip), doc = { ...base, steps: {}, route: { ...base.route, source: 'recorded' } }
  const flight = [{ m: 'f', p: [[49.0097, 2.5479], [41.8003, 12.2389]] }]
  assert.deepEqual(lay(doc, trip, flight).map((l) => Boolean(l.path)), [true, false, false, false, false])
  assert.equal(lay({ ...doc, route: { ...doc.route, flights: false } }, trip, flight)[0].path, null)
})
test('a label stays in the middle unless it would hide something; where the user put it, it stays', () => {
  const path = [{ x: 100, y: 100 }, { x: 500, y: 100 }], l = { key: 'k', path, w: 60, h: 26, at: null }, room = { free: { x: 0, y: 0, w: 1000, h: 1000 }, shown: () => true, line: 4, avoid: [] }
  const [m] = placeLabels([l], room)
  assert.deepEqual([m.cx, m.cy, m.at], [300, 100, .5])
  const name = { x: 260, y: 90, w: 80, h: 20 }, [away] = placeLabels([l], { ...room, avoid: [[[name], 100]] })
  assert.ok(away.x >= 340 || away.x + away.w <= 260 || away.y >= 110 || away.y + away.h <= 90)
  const [put] = placeLabels([{ ...l, at: .52 }], { ...room, avoid: [[[name], 100]] })
  assert.ok(Math.abs(put.cx - 308) < .01)
  assert.deepEqual(placeLabels([l, { ...l, at: .1 }], { ...room, shown: () => false }), [])
  const pair = placeLabels([l, { ...l, key: 'j' }], room)
  assert.ok(pair[0].x + 60 <= pair[1].x || pair[1].x + 60 <= pair[0].x || pair[0].y + 26 <= pair[1].y || pair[1].y + 26 <= pair[0].y, 'two labels do not overlap')
})

// -- each leg: where it starts, its own look

const four = () => { const trip = open(all.trips[4]), doc = newPoster(trip); return { trip, doc: { ...doc, steps: {} } } }
const edit = (doc, trip, key, more) => ({ ...doc, route: withLeg(doc.route, lay(doc, trip).find((l) => l.key === key), more) })
const ends = (doc, trip) => lay(doc, trip).map((l) => `${l.a.name}>${l.b.name}`)

test('a leg can start from any shown step; the others do not move', () => {
  const { trip, doc } = four(), star = ['a4002', 'a4003', 'a4005'].reduce((d, k) => edit(d, trip, k, { from: 'a4000' }), doc)
  assert.deepEqual(ends(star, trip), ['Paris>Roma', 'Paris>Napoli', 'Paris>Palermo', 'Palermo>Catania', 'Paris>Athína'])
  for (const l of lay(star, trip)) { assert.deepEqual([l.path[0].x, l.path[0].y], [l.a.x, l.a.y]); assert.deepEqual([l.path.at(-1).x, l.path.at(-1).y], [l.b.x, l.b.y]) }
  assert.deepEqual(ends(edit(star, trip, 'a4003', { from: undefined }), trip)[2], 'Napoli>Palermo')
  assert.deepEqual(ends(edit(doc, trip, 'a4001', { from: 'a4005' }), trip)[0], 'Athína>Roma', 'a later step too')
  assert.deepEqual(ends(edit(doc, trip, 'a4001', { from: 'a4001' }), trip)[0], 'Paris>Roma', 'never from itself')
})
test('the start is hidden, then shown again; or gone: the step before takes its place, the look stays', () => {
  const { trip, doc } = four(), d = edit(doc, trip, 'a4003', { from: 'a4001', color: '#ff0000' }), hidden = { ...d, steps: { a4001: { hidden: true } } }
  const leg = (x, t = trip) => lay(x, t).find((l) => l.key === 'a4003')
  assert.deepEqual([leg(d).a.name, leg(d).lost, leg(hidden).a.name, leg(hidden).lost, leg(hidden).color], ['Roma', false, 'Napoli', true, '#ff0000'])
  const gone = { ...trip, steps: trip.steps.filter((s) => s.key !== 'a4001') }
  assert.deepEqual([leg(d, gone).a.name, leg(d, gone).color], ['Napoli', '#ff0000'])
  const before = { ...d, steps: { a4002: { hidden: true } } }
  assert.equal(leg(before).a.name, 'Roma')
})
test('in a new order the start follows its step, and so does the look of the leg', () => {
  let d = [['a', 48.8, 2.3], ['b', 45.7, 4.8], ['c', 43.3, 5.4], ['d', 43.7, 7.3]].reduce((x, [key, lat, lng]) => withStep(x, { key, name: key, lat, lng }), newFree({ name: 'F' }, { frame: null, dates: '' }))
  const at = (x) => ends(x, tripOf(x))
  d = edit(edit(d, tripOf(d), 'c', { from: 'a', dash: 'dotted' }), tripOf(d), 'd', { from: 'a' })
  assert.deepEqual(at(d), ['a>b', 'a>c', 'a>d'])
  const moved = withStepMoved(d, 'a', 1)
  assert.deepEqual(at(moved), ['b>a', 'a>c', 'a>d'])
  assert.equal(lay(moved, tripOf(moved))[1].dash, 'dotted')
  const first = withStepMoved(withStepMoved(d, 'c', -1), 'c', -1) // nothing arrives at the first step
  assert.deepEqual(at(first), ['c>a', 'a>b', 'a>d'])
  assert.deepEqual(at(withStepMoved(withStepMoved(first, 'c', 1), 'c', 1)), ['a>b', 'a>c', 'a>d'])
  const cut = withoutStep(d, 'a')
  assert.deepEqual(at(cut), ['b>c', 'c>d'])
  assert.deepEqual(cut.route.each, { c: { dash: 'dotted' } }, 'no trace of the removed step')
  assert.deepEqual(withoutStep(d, 'c').route.each, { d: { from: 'a' } })
})
test('the suggested transport follows the chosen start', () => {
  const { trip, doc } = four(), by = (key, from, t = trip) => lay(edit(doc, t, key, { from }), t).find((l) => l.key === key).by
  assert.equal(by('a4002', 'a4000'), null, 'no booking from Paris to Napoli')
  const t = structuredClone(all.trips[4]), paris = [49.0097, 2.5479], napoli = [40.884, 14.291]
  t.reservations.push({ id: 9, type: 'flight', status: 'confirmed', day_id: 4103, end_day_id: 4103, endpoints: [paris, napoli].map(([lat, lng], sequence) => ({ sequence, lat, lng })) })
  assert.equal(by('a4002', 'a4000', open(t)), 'plane')
  assert.equal(by('a4002', 'a4001', open(t)), 'train', 'chosen though it is the step before')
  assert.equal(by('a4004', 'a4002'), 'car', 'the usual way to travel that day')
  assert.deepEqual(Object.keys(trip.travel.booked[0]).sort(), ['a', 'b', 'by', 'from', 'to'], 'nothing else of the bookings is sent')
})
test('each setting follows the general one until changed, and goes back to it', () => {
  const { trip, doc } = four(), leg = (d) => lay(d, trip)[1]
  let d = edit(doc, trip, 'a4002', { from: 'a4000', line: 'straight', color: '#00aa00', width: 9, dash: 'dotted', show: 'both', text: 'x' })
  d = { ...d, route: { ...d.route, color: '#0000ff', width: 2, dash: 'dashed', line: 'curve' } }
  assert.deepEqual([leg(d).color, leg(d).width, leg(d).dash, leg(d).line], ['#00aa00', 9, 'dotted', 'straight'])
  assert.deepEqual([lay(d, trip)[0].color, lay(d, trip)[0].width, lay(d, trip)[0].dash], ['#0000ff', 2, 'dashed'])
  assert.deepEqual(ownLooks(leg(d)), ['line', 'color', 'width', 'dash', 'show', 'text'])
  d = edit(d, trip, 'a4002', { color: undefined })
  assert.equal(leg(d).color, '#0000ff')
  d = { ...d, route: withSameLegs(d.route) }
  assert.deepEqual([ownLooks(leg(d)), leg(d).a.name, d.route.each], [[], 'Paris', { a4002: { from: 'a4000' } }])
})
test('a leg changed line by line before 0.12 keeps that when it is changed again, or gets a start', () => {
  const { trip, doc } = four(), old = { ...doc, route: { ...doc.route, segments: { 'a4000>a4001': 'straight', 'a4001>a4002': 'hidden' }, legs: { ...LABELS, own: { 'a4000>a4001': { show: 'text', text: '2 h', at: .3 } } } } }
  const d = edit(old, trip, 'a4001', { from: 'a4003' })
  assert.deepEqual(d.route.each, { a4001: { line: 'straight', show: 'text', text: '2 h', at: .3, from: 'a4003' } })
  assert.deepEqual([d.route.segments, d.route.legs.own], [{ 'a4001>a4002': 'hidden' }, {}])
  assert.deepEqual(old.route.legs.own['a4000>a4001'].at, .3, 'undo finds the former poster')
  const plain = edit(old, trip, 'a4001', { line: undefined, show: undefined, text: undefined, at: undefined })
  assert.deepEqual([plain.route.each, ownLooks(lay(plain, trip)[0])], [{}, []])
})
test('a recorded route keeps its own order: a chosen start changes nothing there', () => {
  const trip = open(all.trips[1]), doc = { ...newPoster(trip), steps: {} }, runs = madeUpTracks().map((s) => ({ m: 'g', p: s.map((p) => [p.lat, p.lng]) }))
  const rec = (d) => ({ ...d, route: { ...d.route, source: 'recorded' } }), d = edit(doc, trip, trip.steps[3].key, { from: trip.steps[0].key })
  assert.deepEqual(lay(rec(d), trip, runs).map((l) => l.path), lay(rec(doc), trip, runs).map((l) => l.path))
})
test('lines on top of one another can be told apart when curved, and their labels never overlap', () => {
  const { trip, doc } = four(), d = edit(edit(doc, trip, 'a4001', { from: 'a4002' }), trip, 'a4002', { from: 'a4001' }), [a, b] = lay(d, trip)
  const p = pointAt(a.path, .5), q = pointAt(b.path, .5)
  assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 8, 'there and back bend to either side')
  assert.ok(farFrom(a.path, p) < .01 && farFrom(a.path, q) > 8)
  const star = ['a4001', 'a4002', 'a4003', 'a4004', 'a4005'].reduce((x, k) => edit(x, trip, k, { from: 'a4000', line: 'straight' }), doc)
  const placed = placeLabels(lay(star, trip).map((l) => ({ key: l.key, path: l.path, w: 30, h: 30, at: null })), { avoid: [], shown: () => true, free: { x: 0, y: 0, w: 1000, h: 1414 }, line: 4 })
  assert.equal(placed.length, 5)
  for (const [i, x] of placed.entries()) for (const y of placed.slice(i + 1)) assert.ok(x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y)
})
